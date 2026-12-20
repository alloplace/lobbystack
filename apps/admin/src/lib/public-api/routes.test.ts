import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { apiOperations, type ApiOperation } from "@lobbystack/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storageProvider = vi.hoisted(() => ({ name: "storage" }));
const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  createQrLinkForApi: vi.fn(),
  updateQrLinkForApi: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  getAvailabilityForApi: vi.fn(),
  getCallForApi: vi.fn(),
  getContactForApi: vi.fn(),
  updateContactForApi: vi.fn(),
  setContactPasscodesForApi: vi.fn(async (): Promise<unknown[]> => []),
  generateContactPasscodesForApi: vi.fn(),
  cancelAppointmentForApi: vi.fn(),
  getWebhookEndpoint: vi.fn(),
  createWebhookEndpoint: vi.fn(),
  updateWebhookEndpoint: vi.fn(),
  listCallsForApi: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false })),
  listContactsForApi: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false })),
  listStaffForApi: vi.fn(),
  getMeForApi: vi.fn(),
  getPlatformMeForApi: vi.fn(),
  createBusinessForApi: vi.fn(),
  createUserForApi: vi.fn(),
  enqueueAccountSetupEmail: vi.fn(async () => undefined),
  listBusinessesForApi: vi.fn(),
  updateBusinessForApi: vi.fn(),
  createKnowledgeSourceForApi: vi.fn(),
  expandKnowledgeSourceForApi: vi.fn(),
  retryKnowledgeSourceForApi: vi.fn(),
  cancelKnowledgeSourceForApi: vi.fn(),
  createKnowledgeUploadForApi: vi.fn(),
  completeKnowledgeUploadForApi: vi.fn(),
  listKnowledgeSourcesForApi: vi.fn(),
  getKnowledgeSourceForApi: vi.fn(),
  searchKnowledgeForApi: vi.fn(),
  isStarterKnowledgeEnabled: vi.fn(() => true),
  listStarterIndustriesForApi: vi.fn((): unknown[] => []),
  getStarterKnowledgeForApi: vi.fn(),
  applyStarterKnowledgeForApi: vi.fn(),
  removeStarterKnowledgeForApi: vi.fn(),
  upgradeStarterKnowledgeForApi: vi.fn(),
  updateKnowledgeSourceForApi: vi.fn(),
  deleteKnowledgeSourceForApi: vi.fn(async () => undefined),
  listServicesForApi: vi.fn(async () => []),
  createServiceForApi: vi.fn(),
  updateServiceForApi: vi.fn(),
  deleteServiceForApi: vi.fn(async () => undefined),
  getBillingForApi: vi.fn(),
  updateBillingForApi: vi.fn(),
  createCheckoutForApi: vi.fn(),
  getCheckoutForApi: vi.fn(),
  createPackCheckoutForApi: vi.fn(),
  getPackCheckoutForApi: vi.fn(),
  createTopUpCheckoutForApi: vi.fn(),
  getTopUpCheckoutForApi: vi.fn(),
  packCheckoutConfigured: vi.fn((_env: Record<string, string | undefined>) => true),
  setManagedPlanForApi: vi.fn(),
  endManagedPlanForApi: vi.fn(),
  endPromoPlanForApi: vi.fn(),
  getBillingCatalogForApi: vi.fn(),
  applyBillingCatalogForApi: vi.fn(),
  linkBillingCatalogForApi: vi.fn(),
  billingCatalogDeployment: vi.fn((brand: string) => ({ brand, polar: { env: "sandbox", org: "org_test", secretSha256: null, productVars: {} } })),
  listBillingCatalogRunsForApi: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false })),
  createBillingCodeForApi: vi.fn(),
  grantTopUpForApi: vi.fn(),
  revokeTopUpForApi: vi.fn(),
  listBillingCodesForApi: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false })),
  revokeBillingCodeForApi: vi.fn(),
  listBillingPlansForApi: vi.fn(),
  readPolarProductLinks: vi.fn(),
  listRulesForApi: vi.fn(async (): Promise<unknown[]> => []),
  createRuleForApi: vi.fn(),
  updateRuleForApi: vi.fn(),
  deleteRuleForApi: vi.fn(async () => undefined),
  reorderRulesForApi: vi.fn(async (): Promise<unknown[]> => []),
  getReceptionistForApi: vi.fn(),
  updateReceptionistForApi: vi.fn(),
  getPublicProfileForApi: vi.fn(),
  updatePublicProfileForApi: vi.fn(),
  listKnowledgeEntriesForApi: vi.fn(),
  getKnowledgeEntryForApi: vi.fn(),
  updateKnowledgeEntryForApi: vi.fn(),
  deleteKnowledgeEntryForApi: vi.fn(async () => undefined),
  listAppointmentsForApi: vi.fn(),
  resolvePlatformKeyOwner: vi.fn(async () => "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6"),
  requirePlatformBusinessAccess: vi.fn(async () => undefined),
  resolveActingUserId: vi.fn(async () => "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f"),
  listPhoneNumbersForApi: vi.fn(async (): Promise<unknown[]> => []),
  searchPhoneNumbersForApi: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  claimPhoneNumberForApi: vi.fn(),
  getPhoneNumberClaimForApi: vi.fn(),
  releasePhoneNumberForApi: vi.fn(),
  getOnboardingForApi: vi.fn(),
  updateOnboardingForApi: vi.fn(),
  completeOnboardingForApi: vi.fn(),
  getTeamForApi: vi.fn(),
  createTeamInvitationForApi: vi.fn(),
  revokeTeamInvitationForApi: vi.fn(async () => undefined),
  updateTeamMemberForApi: vi.fn(),
  removeTeamMemberForApi: vi.fn(async () => undefined),
  createClaimLinkForApi: vi.fn(),
  listWidgetKeysForApi: vi.fn(async (): Promise<unknown[]> => []),
  createWidgetKeyForApi: vi.fn(),
  updateWidgetKeyForApi: vi.fn(),
  createCalendarConnectLinkForApi: vi.fn(),
  listCalendarConnectionsForApi: vi.fn(async (): Promise<unknown[]> => []),
  listAccountCalendarsForApi: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  updateCalendarConnectionForApi: vi.fn(),
  deleteCalendarConnectionForApi: vi.fn(async () => undefined),
  getNotificationPreferencesForApi: vi.fn(),
  updateNotificationPreferencesForApi: vi.fn(),
  listAiTracesForApi: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false })),
  getAiTraceForApi: vi.fn(),
  // Requests with an Idempotency-Key run the handler once, as the real store does for a new key.
  runIdempotent: vi.fn(async (context: unknown, _scope: unknown, _hash: string, run: (transactional: unknown) => Promise<{ status: number; body: unknown }>) => ({ replayed: false, response: await run(context) })),
}));
const numbers = vi.hoisted(() => ({
  twilio: true,
  provider: { listAvailablePhoneNumbers: vi.fn() },
  searchLimit: vi.fn(async (): Promise<{ allowed: true } | { allowed: false; status: 429 | 503; reason: string }> => ({ allowed: true })),
}));

const appContext = vi.hoisted(() => ({ db: "app" }));
vi.mock("../domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }), createDomainContext: () => appContext }));
vi.mock("../error-reporting", () => ({ reportServerError: vi.fn() }));
vi.mock("../storage", () => ({ getStorageProvider: () => storageProvider }));
vi.mock("../twilio-provider", () => ({ getTwilioProvider: () => numbers.provider, getNumberClaimTokenSecret: () => "number-claim-secret", twilioConfigured: () => numbers.twilio }));
vi.mock("../phone-number-search-limit", () => ({ checkPhoneNumberSearchLimit: numbers.searchLimit }));
const phones = vi.hoisted(() => ({ verified: vi.fn(async (_userId: string) => true) }));
vi.mock("../verified-phone", () => ({ hasVerifiedPhone: phones.verified }));
vi.mock("../auth", () => ({ getAuthDatabase: () => ({ db: "auth" }) }));
const agent = vi.hoisted(() => ({ knowledgeCallAnswer: vi.fn() }));
vi.mock("@lobbystack/agent-core/live/directAnswer", () => agent);
vi.mock("../databases", () => ({ getDatabase: (role: string) => ({ db: role }) }));
// CI runs these tests with a real Redis, where every file's requests share one key's per-minute budget; the limiter has its own tests.
vi.mock("./rate-limit", async (importOriginal) => ({ ...(await importOriginal<typeof import("./rate-limit")>()), enforceApiRateLimit: vi.fn(async () => ({ allowed: true, limit: 120, remaining: 119, resetAt: Math.ceil(Date.now() / 60_000) * 60 })) }));
const invites = vi.hoisted(() => ({ limit: vi.fn(async (): Promise<{ allowed: true } | { allowed: false; status: 429 | 503; reason: string }> => ({ allowed: true })) }));
vi.mock("../fixed-window-limit", () => ({ enforceFixedWindow: invites.limit, fixedWindowLimit: (...args: unknown[]) => args }));
vi.mock("@lobbystack/domain", async () => ({
  ...(await import("../../../../../packages/domain/src/server/publicApi/errors")),
  ...(await import("../../../../../packages/domain/src/server/publicApi/idempotency")),
  ...(await import("../../../../../packages/domain/src/server/publicApi/platformKeys")),
  bearerToken: (await import("../../../../../packages/domain/src/server/publicApi/apiKeys")).bearerToken,
  callerPrincipalId: (await import("../../../../../packages/domain/src/server/publicApi/operations")).callerPrincipalId,
  ...(await import("../../../../../packages/domain/src/server/billingPlans")),
  ...domain,
}));

import { PublicApiError, generatePlatformKey, polarProductLinks } from "@lobbystack/domain";

import { verifyCalendarConnectLinkToken } from "../google-calendar-oauth";
import { v1 } from "./routes";

const apiRoot = fileURLToPath(new URL("../../../app/api/v1/", import.meta.url));
const everyScope = [...new Set(Object.values(apiOperations).flatMap((operation) => (operation.scope ? [operation.scope] : [])))];

function routeFiles(directory = apiRoot, prefix = ""): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = `${directory}${entry}`;
    if (statSync(full).isDirectory()) return routeFiles(`${full}/`, `${prefix}/${entry}`);
    return entry === "route.ts" && !prefix.includes("[...path]") ? [prefix] : [];
  });
}

function call(path: string, init: RequestInit = {}) {
  return new Request(`https://app.example.com/api/v1${path}`, { ...init, headers: { authorization: "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF", ...(init.headers ?? {}) } });
}

beforeEach(() => {
  vi.clearAllMocks();
  domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: everyScope });
});

describe("v1 method handling", () => {
  it("answers unsupported methods on every v1 route with a 405 v1 error and an Allow header", async () => {
    const routes = routeFiles();
    expect(routes.length).toBeGreaterThan(15);
    for (const route of routes) {
      const routeModule = await import(/* @vite-ignore */ `${apiRoot}${route.slice(1)}/route.ts`) as Record<string, unknown>;
      // An alias path serves its operation's method too.
      const supported = (Object.values(apiOperations) as ApiOperation[]).filter((operation) => [operation.path, ...(operation.aliases ?? [])].some((path) => path.replace(/\{([a-z_]+)\}/g, "[$1]") === route)).map((operation) => operation.method as string);
      if (route === "/openapi.json") supported.push("GET");
      for (const method of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
        expect(typeof routeModule[method], `${method} ${route}`).toBe("function");
        if (supported.includes(method)) continue;
        const response = await (routeModule[method] as () => Response | Promise<Response>)();
        expect(response.status, `${method} ${route}`).toBe(405);
        expect(response.headers.get("allow")?.split(", ")).toEqual(expect.arrayContaining([...supported, "OPTIONS"]));
        expect(await response.json()).toEqual({ error: { code: "method_not_allowed", message: expect.any(String) } });
      }
    }
  });

  it("keeps PUT /contacts in the v1 error shape", async () => {
    const { PUT } = await import("../../../app/api/v1/contacts/route");
    const response = PUT();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST, HEAD, OPTIONS");
  });
});

describe("v1 UUID validation", () => {
  const badIds = ["------------------------------------", "not-a-uuid", "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5", "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5fz", "'; drop table calls; --"];

  it.each(badIds)("rejects service_id %j with 400 before any query", async (serviceId) => {
    const response = await v1.getAvailability(call(`/availability?service_id=${encodeURIComponent(serviceId)}&start_date=2026-09-29`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_request", message: "service_id must be a UUID.", details: [{ path: "service_id", message: "Must be a UUID." }] } });
    expect(domain.getAvailabilityForApi).not.toHaveBeenCalled();
  });

  it("requires service_id", async () => {
    const response = await v1.getAvailability(call("/availability?start_date=2026-09-29"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "service_id", message: "Required." }] } });
  });

  it.each([
    ["call_id", () => v1.getCall(call("/calls/x"), { params: Promise.resolve({ call_id: "------------------------------------" }) }), domain.getCallForApi],
    ["contact_id", () => v1.getContact(call("/contacts/x"), { params: Promise.resolve({ contact_id: "123" }) }), domain.getContactForApi],
    ["contact_id", () => v1.updateContact(call("/contacts/x", { method: "PATCH", body: "{\"name\":\"A\"}" }), { params: Promise.resolve({ contact_id: "123" }) }), domain.updateContactForApi],
    ["appointment_id", () => v1.cancelAppointment(call("/appointments/x/cancel", { method: "POST" }), { params: Promise.resolve({ appointment_id: "abc" }) }), domain.cancelAppointmentForApi],
    ["webhook_id", () => v1.getWebhook(call("/webhooks/x"), { params: Promise.resolve({ webhook_id: "abc" }) }), domain.getWebhookEndpoint],
  ] as const)("rejects a malformed %s path id with 400", async (name, run, handler) => {
    const response = await run();
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", message: `${name} must be a UUID.` } });
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes a valid UUID through", async () => {
    domain.getCallForApi.mockResolvedValue({ id: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" });
    const response = await v1.getCall(call("/calls/x"), { params: Promise.resolve({ call_id: "5D0BD9A4-7E1C-4A51-9A50-8E1B2C3D4E5F" }) });
    expect(response.status).toBe(200);
  });
});

describe("v1 list filters", () => {
  it("passes the call start-time range to the domain", async () => {
    const response = await v1.listCalls(call(`/calls?started_after=${encodeURIComponent("2026-09-26T00:00:00-04:00")}&started_before=2026-09-27T04:00:00Z&limit=10`));
    expect(response.status).toBe(200);
    expect(domain.listCallsForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { limit: 10, startedAfter: new Date("2026-09-26T04:00:00.000Z"), startedBefore: new Date("2026-09-27T04:00:00.000Z") });
  });

  it("rejects a start time that is not a timestamp", async () => {
    const response = await v1.listCalls(call("/calls?started_after=yesterday"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", message: "started_after must be an ISO 8601 timestamp." } });
    expect(domain.listCallsForApi).not.toHaveBeenCalled();
  });

  it("passes a trimmed name search to the domain and ignores an empty one", async () => {
    await v1.listContacts(call("/contacts?name=%20whit%20"));
    expect(domain.listContactsForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ name: "whit" }));
    await v1.listContacts(call("/contacts?name=%20%20"));
    expect(domain.listContactsForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ name: undefined }));
  });

  it("limits the name search to 200 characters", async () => {
    const response = await v1.listContacts(call(`/contacts?name=${"a".repeat(201)}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "name" }] } });
  });

  it("documents the new filters in the contract", () => {
    expect(apiOperations.listCalls.params.map((param) => param.name)).toEqual(expect.arrayContaining(["started_after", "started_before"]));
    expect(apiOperations.listContacts.params.map((param) => param.name)).toContain("name");
  });
});

describe("contact PINs", () => {
  const ana = "06d9c0dc-f18a-4cc6-a987-ac4963c87113";
  const milan = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";
  const contact = { id: ana, name: "Ana", phone: "+14165550134", email: null, locale: "en", timezone: null, passcode: { set_at: "2026-10-13T21:00:00.000Z", locked: false }, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const setPins = (body: unknown, headers: Record<string, string> = {}) => v1.setContactPasscodes(call("/contacts/passcodes", { method: "POST", headers, body: JSON.stringify(body) }));
  const generate = (body: unknown, headers: Record<string, string> = {}) => v1.generateContactPasscodes(call("/contacts/passcodes/generate", { method: "POST", headers, body: JSON.stringify(body) }));
  const one = (passcode: unknown) => ({ passcodes: [{ contact_id: ana, passcode }] });

  it("sets and removes PINs in one request and answers with the contacts as a list", async () => {
    const contacts = [contact, { ...contact, id: milan, name: "Milan", passcode: null }];
    domain.setContactPasscodesForApi.mockResolvedValue(contacts);
    const body = { passcodes: [{ contact_id: ana, passcode: "480613" }, { contact_id: milan, passcode: null }] };
    const response = await setPins(body);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: contacts, next_cursor: null, has_more: false });
    expect(domain.setContactPasscodesForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), body);
  });

  it("refuses a PIN the dashboard would refuse, before the domain sees it", async () => {
    for (const bad of [
      one("123"), one("123456789"), one("12a4"), one(" 480613"), one(480613), one("1111"), one("123456"), one("9876"),
      { passcodes: [] },
      { passcodes: Array.from({ length: 101 }, () => ({ contact_id: ana, passcode: "480613" })) },
      { passcodes: [{ contact_id: "x", passcode: "480613" }] },
      { passcodes: [{ contact_id: ana }] },
      { passcodes: [{ contact_id: ana, passcode: "480613", name: "Ana" }] },
    ]) expect((await setPins(bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await (await setPins(one("1234"))).json()).toEqual({ error: { code: "invalid_request", message: "The request body is invalid.", details: [{ path: "passcodes.0.passcode", message: "Too easy to guess: avoid one digit repeated or digits in a row, such as 1111 or 1234." }] } });
    expect(domain.setContactPasscodesForApi).not.toHaveBeenCalled();
  });

  it("gives out new PINs in a response no cache may keep", async () => {
    const generated = { contacts: [{ ...contact, new_passcode: "480613" }], remaining: 4 };
    domain.generateContactPasscodesForApi.mockResolvedValue(generated);
    const named = await generate({ contact_ids: [ana], length: 6 });
    expect(named.status).toBe(200);
    expect(named.headers.get("cache-control")).toBe("no-store");
    expect(await named.json()).toEqual({ data: generated });
    expect(domain.generateContactPasscodesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), { contact_ids: [ana], length: 6 });
    expect((await generate({})).status).toBe(200);
    expect(domain.generateContactPasscodesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), {});
    for (const bad of [{ length: 3 }, { length: 9 }, { length: 4.5 }, { length: "6" }, { contact_ids: [] }, { contact_ids: ["x"] }, { contact_ids: Array.from({ length: 101 }, () => ana) }, { all: true }]) {
      expect((await generate(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.generateContactPasscodesForApi).toHaveBeenCalledTimes(2);
  });

  it("never keeps a PIN in an idempotency record", async () => {
    domain.generateContactPasscodesForApi.mockResolvedValue({ contacts: [], remaining: 0 });
    expect((await setPins(one("480613"), { "Idempotency-Key": "pins-1" })).status).toBe(200);
    expect((await generate({}, { "Idempotency-Key": "pins-2" })).status).toBe(200);
    expect(domain.runIdempotent).not.toHaveBeenCalled();
    expect(apiOperations.setContactPasscodes).not.toHaveProperty("idempotent");
    expect(apiOperations.generateContactPasscodes).not.toHaveProperty("idempotent");
  });

  it("needs contacts:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["contacts:read"] });
    expect((await setPins(one("480613"))).status).toBe(403);
    expect((await generate({})).status).toBe(403);
    expect(domain.setContactPasscodesForApi).not.toHaveBeenCalled();
    expect(domain.generateContactPasscodesForApi).not.toHaveBeenCalled();
  });
});

describe("GET /staff", () => {
  it("requires business:read", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["appointments:write"] });
    const response = await v1.listStaff(call("/staff"));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("business:read") } });
    expect(domain.listStaffForApi).not.toHaveBeenCalled();
  });

  it("returns every staff member on one page, scoped to the key's business", async () => {
    const member = { id: "06d9c0dc-f18a-4cc6-a987-ac4963c87113", name: "Sam", active: true, timezone: "UTC", service_ids: [], created_at: "2026-09-27T12:00:00.000Z", updated_at: "2026-09-27T12:00:00.000Z" };
    domain.listStaffForApi.mockResolvedValue([member]);
    const response = await v1.listStaff(call("/staff"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [member], next_cursor: null, has_more: false });
    expect(domain.listStaffForApi).toHaveBeenCalledWith(expect.anything(), { businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6" });
  });

  it("rejects a malformed staff_id on GET /availability with 400", async () => {
    const response = await v1.getAvailability(call("/availability?service_id=5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f&start_date=2026-09-29&staff_id=nope"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", message: "staff_id must be a UUID." } });
    expect(domain.getAvailabilityForApi).not.toHaveBeenCalled();
  });
});

describe("knowledge sources", () => {
  const sourceId = "06d9c0dc-f18a-4cc6-a987-ac4963c87113";
  const source = { id: sourceId, type: "website", title: "https://maple.example/", url: "https://maple.example/", status: "processing", error: null, active: true, page_limit: 10, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };

  it("starts reading a website and answers 202 with the source", async () => {
    domain.createKnowledgeSourceForApi.mockResolvedValue(source);
    const response = await v1.createKnowledgeSource(call("/knowledge/sources", { method: "POST", body: JSON.stringify({ type: "website", url: " maple.example " }) }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ data: source });
    expect(domain.createKnowledgeSourceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { type: "website", url: "maple.example" });
  });

  it("takes only websites for now", async () => {
    const response = await v1.createKnowledgeSource(call("/knowledge/sources", { method: "POST", body: JSON.stringify({ type: "file", url: "https://maple.example" }) }));
    expect(response.status).toBe(400);
    expect(domain.createKnowledgeSourceForApi).not.toHaveBeenCalled();
  });

  it.each([
    ["expand", () => v1.expandKnowledgeSource, () => domain.expandKnowledgeSourceForApi, 202],
    ["retry", () => v1.retryKnowledgeSource, () => domain.retryKnowledgeSourceForApi, 202],
    ["cancel", () => v1.cancelKnowledgeSource, () => domain.cancelKnowledgeSourceForApi, 200],
  ] as const)("%s passes the source id to the domain", async (action, route, operation, status) => {
    operation().mockResolvedValue(source);
    const response = await route()(call(`/knowledge/sources/${sourceId}/${action}`, { method: "POST" }), { params: Promise.resolve({ source_id: sourceId }) });
    expect(response.status).toBe(status);
    expect(operation()).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), sourceId);
    const malformed = await route()(call("/knowledge/sources/x/expand", { method: "POST" }), { params: Promise.resolve({ source_id: "x" }) });
    expect(malformed.status).toBe(400);
  });

  it("reserves an upload with the storage provider and checks the request first", async () => {
    const upload = { upload_id: sourceId, upload_url: "https://storage.example/put", upload_headers: { "content-type": "application/pdf" }, expires_at: "2026-10-11T12:15:00.000Z" };
    domain.createKnowledgeUploadForApi.mockResolvedValue(upload);
    const body = { file_name: "prices.pdf", content_type: "application/pdf", length: 2048, checksum_sha256: `${"A".repeat(43)}=` };
    const response = await v1.createKnowledgeUpload(call("/knowledge/uploads", { method: "POST", body: JSON.stringify(body) }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: upload });
    expect(domain.createKnowledgeUploadForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), body, storageProvider);
    for (const bad of [{ ...body, content_type: "application/zip" }, { ...body, length: 25 * 1024 * 1024 + 1 }, { ...body, checksum_sha256: "nope" }, { ...body, file_name: ".." }]) {
      expect((await v1.createKnowledgeUpload(call("/knowledge/uploads", { method: "POST", body: JSON.stringify(bad) }))).status).toBe(400);
    }
    expect(domain.createKnowledgeUploadForApi).toHaveBeenCalledTimes(1);
  });

  it("completes an upload by its id and answers 202 with the file source", async () => {
    domain.completeKnowledgeUploadForApi.mockResolvedValue({ ...source, type: "file", url: null, page_limit: null, status: "pending" });
    const response = await v1.completeKnowledgeUpload(call(`/knowledge/uploads/${sourceId}/complete`, { method: "POST", body: JSON.stringify({ title: "Price list" }) }), { params: Promise.resolve({ upload_id: sourceId }) });
    expect(response.status).toBe(202);
    expect(domain.completeKnowledgeUploadForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), sourceId, { title: "Price list" }, storageProvider);
    const malformed = await v1.completeKnowledgeUpload(call("/knowledge/uploads/x/complete", { method: "POST", body: "{}" }), { params: Promise.resolve({ upload_id: "x" }) });
    expect(malformed.status).toBe(400);
  });

  it("needs knowledge:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    const response = await v1.expandKnowledgeSource(call(`/knowledge/sources/${sourceId}/expand`, { method: "POST" }), { params: Promise.resolve({ source_id: sourceId }) });
    expect(response.status).toBe(403);
    expect(domain.expandKnowledgeSourceForApi).not.toHaveBeenCalled();
  });

  it("lists sources by type and status, and refuses values it doesn't know", async () => {
    domain.listKnowledgeSourcesForApi.mockResolvedValue({ data: [source], next_cursor: null, has_more: false });
    const response = await v1.listKnowledgeSources(call("/knowledge/sources?type=page&status=indexed"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [source], next_cursor: null, has_more: false });
    expect(domain.listKnowledgeSourcesForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ type: "page", status: "indexed" }));
    expect((await v1.listKnowledgeSources(call("/knowledge/sources?type=video"))).status).toBe(400);
    expect((await v1.listKnowledgeSources(call("/knowledge/sources?status=done"))).status).toBe(400);
    expect(domain.listKnowledgeSourcesForApi).toHaveBeenCalledTimes(1);
  });

  it("reads, turns off and deletes a source by its id", async () => {
    const params = { params: Promise.resolve({ source_id: sourceId }) };
    domain.getKnowledgeSourceForApi.mockResolvedValue(source);
    expect(await (await v1.getKnowledgeSource(call(`/knowledge/sources/${sourceId}`), params)).json()).toEqual({ data: source });
    domain.updateKnowledgeSourceForApi.mockResolvedValue({ ...source, active: false });
    const updated = await v1.updateKnowledgeSource(call(`/knowledge/sources/${sourceId}`, { method: "PATCH", body: JSON.stringify({ active: false }) }), { params: Promise.resolve({ source_id: sourceId }) });
    expect(updated.status).toBe(200);
    expect(domain.updateKnowledgeSourceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), sourceId, { active: false });
    // Only whether it's on and who it's for can change on a source; an empty change reaches the domain, which refuses it.
    for (const bad of [{ title: "Prices" }, { audience: "some" }, { receptionist_ids: [] }]) {
      expect((await v1.updateKnowledgeSource(call(`/knowledge/sources/${sourceId}`, { method: "PATCH", body: JSON.stringify(bad) }), { params: Promise.resolve({ source_id: sourceId }) })).status).toBe(400);
    }
    const deleted = await v1.deleteKnowledgeSource(call(`/knowledge/sources/${sourceId}`, { method: "DELETE" }), { params: Promise.resolve({ source_id: sourceId }) });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ data: { id: sourceId, deleted: true } });
    expect(domain.deleteKnowledgeSourceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), sourceId);
  });
});

describe("knowledge search", () => {
  it("runs the receptionist's search for the query, with what a call would hear", async () => {
    const result = { query: "parking fees", outcome: "empty", mode: "hybrid", failure: null, duration_ms: 41, token_budget: 3000, evidence: [], receptionist_result: { outcome: "empty", matches: [] }, call_answer: "The business's knowledge base has nothing on this question.", snapshot: null, trace: {} };
    domain.searchKnowledgeForApi.mockResolvedValue(result);
    const response = await v1.searchKnowledge(call("/knowledge/search", { method: "POST", body: JSON.stringify({ query: "  parking fees " }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: result });
    expect(domain.searchKnowledgeForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), { query: "parking fees" }, { callAnswer: agent.knowledgeCallAnswer });
  });

  it("needs a query of up to 2,000 characters and knowledge:read", async () => {
    for (const body of [{}, { query: "   " }, { query: "x".repeat(2001) }, { query: "parking", limit: 3 }]) {
      expect((await v1.searchKnowledge(call("/knowledge/search", { method: "POST", body: JSON.stringify(body) }))).status).toBe(400);
    }
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.searchKnowledge(call("/knowledge/search", { method: "POST", body: JSON.stringify({ query: "parking" }) }))).status).toBe(403);
    expect(domain.searchKnowledgeForApi).not.toHaveBeenCalled();
  });
});

describe("industry starter knowledge", () => {
  const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
  const view = { industry: "strata_management", load: null };
  const strata = { key: "strata_management", name: "Strata property management", names: { en: "Strata property management", fr: "Gestion de copropriétés (strata)", es: "Administración de condominios (strata)", sr: "Upravljanje stambenim zajednicama (strata)" }, group: "property", version: 1, languages: ["en", "fr"] };
  const post = (path: string, body: unknown, key?: string) => new Request(`https://app.example.com/api/v1${path}`, { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${key ?? "lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF"}` } });

  it("lists the industries, and reads, adds and removes the business's starter knowledge", async () => {
    domain.listStarterIndustriesForApi.mockReturnValue([strata]);
    const industries = await v1.listStarterIndustries(call("/starter-knowledge/industries"));
    expect(industries.status).toBe(200);
    expect(await industries.json()).toEqual({ data: [strata], next_cursor: null, has_more: false });

    domain.getStarterKnowledgeForApi.mockResolvedValue(view);
    expect(await (await v1.getStarterKnowledge(call("/starter-knowledge"))).json()).toEqual({ data: view });
    expect(domain.getStarterKnowledgeForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId }));

    // The worker adds it after the answer, so a POST answers 202 with the load queued.
    domain.applyStarterKnowledgeForApi.mockResolvedValue(view);
    const applied = await v1.applyStarterKnowledge(post("/starter-knowledge", { industry: " strata_management " }));
    expect(applied.status).toBe(202);
    expect(domain.applyStarterKnowledgeForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId }), { industry: "strata_management" });
    for (const bad of [{}, { industry: "" }, { industry: "x".repeat(65) }, { industry: "plumbing", origin: "onboarding" }]) {
      expect((await v1.applyStarterKnowledge(post("/starter-knowledge", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.applyStarterKnowledgeForApi).toHaveBeenCalledTimes(1);

    domain.removeStarterKnowledgeForApi.mockResolvedValue({ deleted: 21, owner_kept: ["Paying strata fees"] });
    const removed = await v1.removeStarterKnowledge(call("/starter-knowledge", { method: "DELETE" }));
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ data: { deleted: 21, owner_kept: ["Paying strata fees"] } });
  });

  it("answers 403 forbidden where the deployment doesn't offer it, before the domain sees anything", async () => {
    domain.isStarterKnowledgeEnabled.mockReturnValue(false);
    try {
      for (const response of [
        await v1.listStarterIndustries(call("/starter-knowledge/industries")),
        await v1.getStarterKnowledge(call("/starter-knowledge")),
        await v1.applyStarterKnowledge(post("/starter-knowledge", { industry: "strata_management" })),
        await v1.removeStarterKnowledge(call("/starter-knowledge", { method: "DELETE" })),
      ]) {
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ error: { code: "forbidden", message: "Industry starter knowledge isn't available on this deployment." } });
      }
      expect(domain.getStarterKnowledgeForApi).not.toHaveBeenCalled();
      expect(domain.applyStarterKnowledgeForApi).not.toHaveBeenCalled();
      expect(domain.removeStarterKnowledgeForApi).not.toHaveBeenCalled();
    } finally {
      domain.isStarterKnowledgeEnabled.mockReturnValue(true);
    }
  });

  it("needs knowledge:read to read and knowledge:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["knowledge:read"] });
    domain.getStarterKnowledgeForApi.mockResolvedValue(view);
    expect((await v1.getStarterKnowledge(call("/starter-knowledge"))).status).toBe(200);
    expect((await v1.applyStarterKnowledge(post("/starter-knowledge", { industry: "strata_management" }))).status).toBe(403);
    expect((await v1.removeStarterKnowledge(call("/starter-knowledge", { method: "DELETE" }))).status).toBe(403);
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.getStarterKnowledge(call("/starter-knowledge"))).status).toBe(403);
    expect(domain.applyStarterKnowledgeForApi).not.toHaveBeenCalled();
  });

  it("lets only an operator's platform key run an upgrade, and answers a dry run with 200", async () => {
    const result = { industry: "strata_management", version: 2, dry_run: false, businesses: [], has_more: false };
    // A per-business key can't: the run reaches every business with the industry's starter knowledge.
    expect((await v1.upgradeStarterKnowledge(post("/starter-knowledge/upgrades", { industry: "strata_management" }))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = generatePlatformKey({ name: "Operator", partner: "lobbystack", ownerEmail: "ops@example.com", access: "all" });
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    try {
      const refused = await v1.upgradeStarterKnowledge(post("/starter-knowledge/upgrades", { industry: "strata_management" }, partner.key));
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringContaining("upgrade businesses' starter knowledge") } });
      expect(domain.upgradeStarterKnowledgeForApi).not.toHaveBeenCalled();

      domain.upgradeStarterKnowledgeForApi.mockResolvedValueOnce({ ...result, dry_run: true });
      const plan = await v1.upgradeStarterKnowledge(post("/starter-knowledge/upgrades", { industry: "strata_management", dry_run: true }, operator.key));
      expect(plan.status).toBe(200);
      expect(domain.upgradeStarterKnowledgeForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
        key: { platformKeyId: operator.entry.id, partnerId: "lobbystack", actingUserId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6" },
        body: { industry: "strata_management", dry_run: true, limit: 100, per_hour: 60 },
      }));

      domain.upgradeStarterKnowledgeForApi.mockResolvedValueOnce(result);
      const queued = await v1.upgradeStarterKnowledge(post("/starter-knowledge/upgrades", { industry: "strata_management", limit: 500, per_hour: 30 }, operator.key));
      expect(queued.status).toBe(202);
      expect(await queued.json()).toEqual({ data: result });
      expect(domain.upgradeStarterKnowledgeForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ body: { industry: "strata_management", dry_run: false, limit: 500, per_hour: 30 } }));

      const calls = domain.upgradeStarterKnowledgeForApi.mock.calls.length;
      for (const bad of [{}, { industry: "strata_management", limit: 501 }, { industry: "strata_management", per_hour: 0 }, { industry: "strata_management", businesses: [] }]) {
        expect((await v1.upgradeStarterKnowledge(post("/starter-knowledge/upgrades", bad, operator.key))).status, JSON.stringify(bad)).toBe(400);
      }
      expect(domain.upgradeStarterKnowledgeForApi.mock.calls.length).toBe(calls);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("knowledge entries", () => {
  const entryId = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";
  const entry = { id: entryId, type: "faq", title: "Do you park?", content: "Behind the building.", tags: [], priority: 0, active: true, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const params = () => ({ params: Promise.resolve({ entry_id: entryId }) });

  it("lists entries by type", async () => {
    domain.listKnowledgeEntriesForApi.mockResolvedValue({ data: [entry], next_cursor: null, has_more: false });
    const response = await v1.listKnowledgeEntries(call("/knowledge?type=faq"));
    expect(response.status).toBe(200);
    expect(domain.listKnowledgeEntriesForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ type: "faq" }));
    expect((await v1.listKnowledgeEntries(call("/knowledge?type=website"))).status).toBe(400);
  });

  it("edits the fields sent and checks them first", async () => {
    domain.updateKnowledgeEntryForApi.mockResolvedValue({ ...entry, title: "Is there parking?", priority: 5 });
    const response = await v1.updateKnowledgeEntry(call(`/knowledge/${entryId}`, { method: "PATCH", body: JSON.stringify({ title: " Is there parking? ", priority: 5, tags: ["parking"] }) }), params());
    expect(response.status).toBe(200);
    expect(domain.updateKnowledgeEntryForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), entryId, { title: "Is there parking?", priority: 5, tags: ["parking"] });
    for (const bad of [{ title: "" }, { priority: 101 }, { priority: 1.5 }, { type: "text" }, { question: "Parking?" }]) {
      expect((await v1.updateKnowledgeEntry(call(`/knowledge/${entryId}`, { method: "PATCH", body: JSON.stringify(bad) }), params())).status).toBe(400);
    }
    expect(domain.updateKnowledgeEntryForApi).toHaveBeenCalledTimes(1);
  });

  it("reads and deletes an entry by its id", async () => {
    domain.getKnowledgeEntryForApi.mockResolvedValue(entry);
    expect(await (await v1.getKnowledgeEntry(call(`/knowledge/${entryId}`), params())).json()).toEqual({ data: entry });
    const deleted = await v1.deleteKnowledgeEntry(call(`/knowledge/${entryId}`, { method: "DELETE" }), params());
    expect(await deleted.json()).toEqual({ data: { id: entryId, deleted: true } });
    expect((await v1.getKnowledgeEntry(call("/knowledge/sources"), { params: Promise.resolve({ entry_id: "sources" }) })).status).toBe(400);
  });

  it("refuses a malformed id before it reaches the domain", async () => {
    const entry = () => ({ params: Promise.resolve({ entry_id: "x" }) });
    const source = () => ({ params: Promise.resolve({ source_id: "x" }) });
    expect((await v1.updateKnowledgeEntry(call("/knowledge/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), entry())).status).toBe(400);
    expect((await v1.deleteKnowledgeEntry(call("/knowledge/x", { method: "DELETE" }), entry())).status).toBe(400);
    expect((await v1.getKnowledgeSource(call("/knowledge/sources/x"), source())).status).toBe(400);
    expect((await v1.updateKnowledgeSource(call("/knowledge/sources/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), source())).status).toBe(400);
    expect((await v1.deleteKnowledgeSource(call("/knowledge/sources/x", { method: "DELETE" }), source())).status).toBe(400);
    for (const operation of [domain.updateKnowledgeEntryForApi, domain.deleteKnowledgeEntryForApi, domain.getKnowledgeSourceForApi, domain.updateKnowledgeSourceForApi, domain.deleteKnowledgeSourceForApi]) expect(operation).not.toHaveBeenCalled();
  });

  it("needs knowledge:read to read and knowledge:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["knowledge:write"] });
    expect((await v1.listKnowledgeEntries(call("/knowledge"))).status).toBe(403);
    expect((await v1.getKnowledgeSource(call(`/knowledge/sources/${entryId}`), { params: Promise.resolve({ source_id: entryId }) })).status).toBe(403);
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["knowledge:read"] });
    expect((await v1.deleteKnowledgeEntry(call(`/knowledge/${entryId}`, { method: "DELETE" }), params())).status).toBe(403);
    expect(domain.listKnowledgeEntriesForApi).not.toHaveBeenCalled();
    expect(domain.getKnowledgeSourceForApi).not.toHaveBeenCalled();
    expect(domain.deleteKnowledgeEntryForApi).not.toHaveBeenCalled();
  });
});

describe("services", () => {
  const serviceId = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";
  const staffId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
  const service = { id: serviceId, name: "Cut", slug: "cut", description: null, duration_minutes: 30, active: true, staff_ids: [], created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const params = (id = serviceId) => ({ params: Promise.resolve({ service_id: id }) });

  it("lists turned-off services only when asked", async () => {
    expect((await v1.listServices(call("/services"))).status).toBe(200);
    expect(domain.listServicesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { includeInactive: undefined });
    await v1.listServices(call("/services?include_inactive=true"));
    expect(domain.listServicesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { includeInactive: true });
    await v1.listServices(call("/services?include_inactive=false"));
    expect(domain.listServicesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { includeInactive: false });
    expect((await v1.listServices(call("/services?include_inactive=yes"))).status).toBe(400);
  });

  it("adds a service with checked fields and answers 201", async () => {
    domain.createServiceForApi.mockResolvedValue(service);
    const response = await v1.createService(call("/services", { method: "POST", body: JSON.stringify({ name: " Cut ", slug: " Cut ", duration_minutes: 30, staff_ids: [staffId] }) }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: service });
    expect(domain.createServiceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { name: "Cut", slug: "cut", duration_minutes: 30, staff_ids: [staffId] });
    for (const bad of [{ name: "Cut" }, { name: "Cut", duration_minutes: 0 }, { name: "Cut", duration_minutes: 1_441 }, { name: "Cut", duration_minutes: 30.5 }, { name: "", duration_minutes: 30 }, { name: "Cut", duration_minutes: 30, slug: "cut here" }, { name: "Cut", duration_minutes: 30, staff_ids: ["x"] }, { name: "Cut", duration_minutes: 30, price: 10 }]) {
      expect((await v1.createService(call("/services", { method: "POST", body: JSON.stringify(bad) }))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.createServiceForApi).toHaveBeenCalledTimes(1);
  });

  it("changes and deletes a service by its id", async () => {
    domain.updateServiceForApi.mockResolvedValue({ ...service, active: false });
    const updated = await v1.updateService(call(`/services/${serviceId}`, { method: "PATCH", body: JSON.stringify({ active: false, description: null }) }), params());
    expect(updated.status).toBe(200);
    expect(domain.updateServiceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), serviceId, { active: false, description: null });
    const deleted = await v1.deleteService(call(`/services/${serviceId}`, { method: "DELETE" }), params());
    expect(await deleted.json()).toEqual({ data: { id: serviceId, deleted: true } });
    expect(domain.deleteServiceForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), serviceId);
    expect((await v1.updateService(call("/services/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), params("x"))).status).toBe(400);
    expect((await v1.deleteService(call("/services/x", { method: "DELETE" }), params("x"))).status).toBe(400);
    expect(domain.updateServiceForApi).toHaveBeenCalledTimes(1);
    expect(domain.deleteServiceForApi).toHaveBeenCalledTimes(1);
  });

  it("needs business:write to change services", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.createService(call("/services", { method: "POST", body: JSON.stringify({ name: "Cut", duration_minutes: 30 }) }))).status).toBe(403);
    expect((await v1.deleteService(call(`/services/${serviceId}`, { method: "DELETE" }), params())).status).toBe(403);
    expect((await v1.updateService(call(`/services/${serviceId}`, { method: "PATCH", body: JSON.stringify({ active: false }) }), params())).status).toBe(403);
    expect(domain.updateServiceForApi).not.toHaveBeenCalled();
    expect(domain.createServiceForApi).not.toHaveBeenCalled();
    expect(domain.deleteServiceForApi).not.toHaveBeenCalled();
  });
});

describe("billing", () => {
  const billing = { plan: "free_cloud", managed: false, subscription_state: null, billing_interval: null, current_period_end: null, spending_cap_cents: null, overage_spend_cents: 0, spending_cap_reached: false };
  const checkoutId = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";
  const platformKey = () => generatePlatformKey({ name: "Operator", partner: "lobbystack", ownerEmail: "ops@example.com", access: "all" });

  it("reads the plan and sets the spending cap", async () => {
    domain.getBillingForApi.mockResolvedValue(billing);
    expect(await (await v1.getBilling(call("/billing"))).json()).toEqual({ data: billing });
    domain.updateBillingForApi.mockResolvedValue({ ...billing, spending_cap_cents: 5_000 });
    expect((await v1.updateBilling(call("/billing", { method: "PATCH", body: JSON.stringify({ spending_cap_cents: 5_000 }) }))).status).toBe(200);
    expect(domain.updateBillingForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { spending_cap_cents: 5_000 });
    for (const bad of [{}, { spending_cap_cents: -1 }, { spending_cap_cents: 1.5 }, { plan: "pro" }]) {
      expect((await v1.updateBilling(call("/billing", { method: "PATCH", body: JSON.stringify(bad) }))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.updateBillingForApi).toHaveBeenCalledTimes(1);
  });

  it("lists the plans the deployment offers", async () => {
    const plans = { currency: "cad", source: "catalog", plans: [] };
    domain.listBillingPlansForApi.mockResolvedValue(plans);
    const response = await v1.listBillingPlans(call("/billing/plans"));
    expect(await response.json()).toEqual({ data: plans });
    expect(domain.listBillingPlansForApi).toHaveBeenCalledTimes(1);
  });

  it("starts a checkout only for a plan and interval this deployment sells", async () => {
    vi.stubEnv("POLAR_ACCESS_TOKEN", "polar-token");
    vi.stubEnv("POLAR_ORGANIZATION_ID", "org");
    vi.stubEnv("POLAR_PRO_MONTHLY_PRODUCT_ID", "prod_pro_monthly");
    // No catalog rows: the product variables decide.
    domain.readPolarProductLinks.mockImplementation(async () => polarProductLinks({ plans: [], prices: [] }, process.env));
    try {
      domain.createCheckoutForApi.mockResolvedValue({ id: checkoutId, plan: "pro", interval: "monthly", status: "pending", checkout_url: null, error: null, paid: false, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" });
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) }))).status).toBe(202);
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { plan: "pro", interval: "monthly" }, { available: true, checkLimit: expect.any(Function) });
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "annual" }) }));
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { plan: "pro", interval: "annual" }, { available: false, checkLimit: expect.any(Function) });
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "enterprise", interval: "monthly" }) }))).status).toBe(400);
      domain.getCheckoutForApi.mockResolvedValue({ id: checkoutId });
      expect((await v1.getCheckout(call(`/billing/checkout/${checkoutId}`), { params: Promise.resolve({ checkout_id: checkoutId }) })).status).toBe(200);
      expect((await v1.getCheckout(call("/billing/checkout/x"), { params: Promise.resolve({ checkout_id: "x" }) })).status).toBe(400);

      // Once a link makes Pro active, its linked products decide, whatever the variables say.
      const pro = { code: "pro" as const, status: "active" as const, sold: true, custom: false, overage: true, voice_sec: null, sms_seg: null, calls_out: null, chat_units: null, kb_bytes: null, numbers: null, receptionists: null, voice_rate: null, sms_rate: null, call_rate: null, ai_sms_seg: null, ai_sms_rate: null, sort: 20 };
      domain.readPolarProductLinks.mockImplementation(async () => polarProductLinks({ plans: [pro], prices: [{ plan: "pro", tier: "pro", status: "active", period: "annual", currency: "cad", cents: 96_000, per_month: 8_000, provider_ref: "prod_pro_annual", retired: false }] }, process.env));
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "annual" }) }));
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { plan: "pro", interval: "annual" }, { available: true, checkLimit: expect.any(Function) });
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) }));
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { plan: "pro", interval: "monthly" }, { available: false, checkLimit: expect.any(Function) });

      // Without Polar's token nothing sells, and the catalog isn't read.
      vi.stubEnv("POLAR_ACCESS_TOKEN", "");
      domain.readPolarProductLinks.mockClear();
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "annual" }) }));
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { plan: "pro", interval: "annual" }, { available: false, checkLimit: expect.any(Function) });
      expect(domain.readPolarProductLinks).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("starts a prepaid pack's checkout only where the deployment's provider is set up, counted with plan checkouts", async () => {
    const pack = { id: checkoutId, pack: "pack_250_90", status: "pending", checkout_url: null, error: null, paid: false, expires_at: "2026-11-09T12:15:00.000Z", created_at: "2026-11-09T12:00:00.000Z", updated_at: "2026-11-09T12:00:00.000Z" };
    const buy = async (body: Record<string, unknown>) => await v1.createPackCheckout(call("/billing/packs/checkout", { method: "POST", body: JSON.stringify(body) }));
    domain.createPackCheckoutForApi.mockResolvedValue(pack);
    try {
      const response = await buy({ pack: "pack_250_90", billing_email: "billing@example.com" });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ data: pack });
      expect(domain.createPackCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { pack: "pack_250_90", billing_email: "billing@example.com" }, { available: true, checkLimit: expect.any(Function) });
      expect(domain.packCheckoutConfigured).toHaveBeenLastCalledWith(process.env);
      // Without the provider's settings no pack sells.
      domain.packCheckoutConfigured.mockReturnValueOnce(false);
      await buy({ pack: "pack_250_90" });
      expect(domain.createPackCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { pack: "pack_250_90" }, { available: false, checkLimit: expect.any(Function) });
      for (const bad of [{}, { pack: " " }, { pack: "pack_250_90", plan: "pro" }, { pack: "pack_250_90", billing_email: "billing" }]) {
        expect((await buy(bad)).status, JSON.stringify(bad)).toBe(400);
      }
      expect(domain.createPackCheckoutForApi).toHaveBeenCalledTimes(2);

      domain.getPackCheckoutForApi.mockResolvedValue({ ...pack, status: "ready", checkout_url: "https://checkout.stripe.com/c/pay/cs_1" });
      const read = await v1.getPackCheckout(call(`/billing/packs/checkout/${checkoutId}`), { params: Promise.resolve({ checkout_id: checkoutId }) });
      expect(read.status).toBe(200);
      expect(await read.json()).toMatchObject({ data: { status: "ready", checkout_url: "https://checkout.stripe.com/c/pay/cs_1" } });
      expect(domain.getPackCheckoutForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), checkoutId);
      expect((await v1.getPackCheckout(call("/billing/packs/checkout/x"), { params: Promise.resolve({ checkout_id: "x" }) })).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("starts a top-up's checkout as a pack's, only where the deployment's provider is set up, counted with plan checkouts", async () => {
    const topUp = { id: checkoutId, top_up: "topup_100_90", status: "pending", top_up_id: null, top_up_status: null, checkout_url: null, error: null, paid: false, expires_at: "2026-11-26T12:15:00.000Z", created_at: "2026-11-26T12:00:00.000Z", updated_at: "2026-11-26T12:00:00.000Z" };
    const buy = async (body: Record<string, unknown>) => await v1.createTopUpCheckout(call("/billing/top-ups/checkout", { method: "POST", body: JSON.stringify(body) }));
    domain.createTopUpCheckoutForApi.mockResolvedValue(topUp);
    try {
      const response = await buy({ top_up: "topup_100_90", billing_email: "billing@example.com" });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ data: topUp });
      expect(domain.createTopUpCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { top_up: "topup_100_90", billing_email: "billing@example.com" }, { available: true, checkLimit: expect.any(Function) });
      domain.packCheckoutConfigured.mockReturnValueOnce(false);
      await buy({ top_up: "topup_100_90" });
      expect(domain.createTopUpCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { top_up: "topup_100_90" }, { available: false, checkLimit: expect.any(Function) });
      for (const bad of [{}, { top_up: " " }, { pack: "topup_100_90" }, { top_up: "topup_100_90", billing_email: "billing" }]) {
        expect((await buy(bad)).status, JSON.stringify(bad)).toBe(400);
      }
      expect(domain.createTopUpCheckoutForApi).toHaveBeenCalledTimes(2);

      domain.getTopUpCheckoutForApi.mockResolvedValue({ ...topUp, status: "paid", paid: true, top_up_id: "4b0c5a1e-6f7d-4c39-9a51-5d5b8f0a2c11", top_up_status: "active" });
      const read = await v1.getTopUpCheckout(call(`/billing/top-ups/checkout/${checkoutId}`), { params: Promise.resolve({ checkout_id: checkoutId }) });
      expect(read.status).toBe(200);
      expect(await read.json()).toMatchObject({ data: { status: "paid", paid: true, top_up_status: "active" } });
      expect(domain.getTopUpCheckoutForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), checkoutId);
      expect((await v1.getTopUpCheckout(call("/billing/top-ups/checkout/x"), { params: Promise.resolve({ checkout_id: "x" }) })).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lets only an operator's platform key manage a plan outside Polar", async () => {
    // A per-business key, even with billing:manage, is refused.
    expect((await v1.setManagedPlan(call("/billing/managed-plan", { method: "POST", body: JSON.stringify({ plan: "enterprise" }) }))).status).toBe(403);
    expect((await v1.endManagedPlan(call("/billing/managed-plan", { method: "DELETE" }))).status).toBe(403);
    // So is a partner's platform key.
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    try {
      const asKey = (key: string, init: RequestInit = {}) => new Request("https://app.example.com/api/v1/billing/managed-plan", { ...init, headers: { authorization: `Bearer ${key}`, "LobbyStack-Business": "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" } });
      expect((await v1.setManagedPlan(asKey(partner.key, { method: "POST", body: JSON.stringify({ plan: "enterprise" }) }))).status).toBe(403);
      domain.setManagedPlanForApi.mockResolvedValue({ ...billing, plan: "enterprise", managed: true });
      const set = await v1.setManagedPlan(asKey(operator.key, { method: "POST", body: JSON.stringify({ plan: "enterprise" }) }));
      expect(set.status).toBe(200);
      expect(await set.json()).toMatchObject({ data: { plan: "enterprise", managed: true } });
      expect((await v1.setManagedPlan(asKey(operator.key, { method: "POST", body: JSON.stringify({ plan: "pro" }) }))).status).toBe(400);
      domain.endManagedPlanForApi.mockResolvedValue(billing);
      expect((await v1.endManagedPlan(asKey(operator.key, { method: "DELETE" }))).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(domain.setManagedPlanForApi).toHaveBeenCalledTimes(1);
    expect(domain.endManagedPlanForApi).toHaveBeenCalledTimes(1);
  });

  it("lets only an operator's platform key end a promo plan", async () => {
    expect((await v1.endPromoPlan(call("/billing/promo-plan", { method: "DELETE" }))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    try {
      const asKey = (key: string) => new Request("https://app.example.com/api/v1/billing/promo-plan", { method: "DELETE", headers: { authorization: `Bearer ${key}`, "LobbyStack-Business": "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" } });
      expect((await v1.endPromoPlan(asKey(partner.key))).status).toBe(403);
      domain.endPromoPlanForApi.mockResolvedValue({ ...billing, plan: "starter", promo_plan: "salons-half-off", plan_ends: "2026-10-23T12:00:00.000Z", plan_ends_with: "tier" });
      const ended = await v1.endPromoPlan(asKey(operator.key));
      expect(ended.status).toBe(200);
      expect(await ended.json()).toMatchObject({ data: { promo_plan: "salons-half-off", plan_ends_with: "tier" } });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(domain.endPromoPlanForApi).toHaveBeenCalledTimes(1);
  });

  it("lets only an operator's platform key grant or revoke a top-up", async () => {
    const topUpId = "6d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";
    const revoke = (request: Request, id = topUpId) => v1.revokeTopUp(request, { params: Promise.resolve({ top_up_id: id }) });
    const body = { voice_seconds: 3_600, days: 30, note: "Spring promotion" };
    // A per-business key, even with billing:manage, is refused.
    expect((await v1.createTopUp(call("/billing/top-ups", { method: "POST", body: JSON.stringify(body) }))).status).toBe(403);
    expect((await revoke(call(`/billing/top-ups/${topUpId}`, { method: "DELETE" }))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    try {
      const asKey = (key: string, path: string, init: RequestInit = {}) => new Request(`https://app.example.com/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "LobbyStack-Business": "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", ...init.headers } });
      expect((await v1.createTopUp(asKey(partner.key, "/billing/top-ups", { method: "POST", body: JSON.stringify(body) }))).status).toBe(403);
      expect(domain.grantTopUpForApi).not.toHaveBeenCalled();
      const topUp = { id: topUpId, source: "grant", code: null, note: "Spring promotion", gives: { voice_seconds: 3_600, alert_sms_segments: 0, outbound_call_attempts: 0, chat_units: 0 }, used: { voice_seconds: 0, alert_sms_segments: 0, outbound_call_attempts: 0, chat_units: 0 }, status: "active", starts_at: "2026-11-26T12:00:00.000Z", ends_at: "2026-12-26T12:00:00.000Z", created_at: "2026-11-26T12:00:00.000Z", revoked_at: null };
      domain.grantTopUpForApi.mockResolvedValue(topUp);
      const granted = await v1.createTopUp(asKey(operator.key, "/billing/top-ups", { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": "grant-1" } }));
      expect(granted.status).toBe(201);
      expect(await granted.json()).toEqual({ data: topUp });
      expect(domain.grantTopUpForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ platformKeyId: operator.entry.id, businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), body);
      // A grant that gives nothing, or ends two ways, is refused before the domain sees it.
      expect((await v1.createTopUp(asKey(operator.key, "/billing/top-ups", { method: "POST", body: JSON.stringify({ note: "Nothing" }) }))).status).toBe(400);
      expect((await v1.createTopUp(asKey(operator.key, "/billing/top-ups", { method: "POST", body: JSON.stringify({ voice_seconds: 60, days: 3, ends_at: "2026-12-31T00:00:00Z" }) }))).status).toBe(400);
      expect(domain.grantTopUpForApi).toHaveBeenCalledTimes(1);
      domain.revokeTopUpForApi.mockResolvedValue({ ...topUp, status: "revoked", revoked_at: "2026-11-27T12:00:00.000Z" });
      expect((await revoke(asKey(partner.key, `/billing/top-ups/${topUpId}`, { method: "DELETE" }))).status).toBe(403);
      const revoked = await revoke(asKey(operator.key, `/billing/top-ups/${topUpId}`, { method: "DELETE" }));
      expect(revoked.status).toBe(200);
      expect(await revoked.json()).toMatchObject({ data: { id: topUpId, status: "revoked" } });
      expect(domain.revokeTopUpForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), topUpId);
      expect((await revoke(asKey(operator.key, "/billing/top-ups/x", { method: "DELETE" }), "x")).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("counts each promo code a key tries against the business's hour and the key's own, and sells promo plans only where Polar is set up", async () => {
    vi.stubEnv("POLAR_ACCESS_TOKEN", "polar-token");
    vi.stubEnv("POLAR_ORGANIZATION_ID", "org");
    try {
      const promo = { plan: "promo", interval: "monthly", promo_code: "SALON50" };
      // The domain counts the try once the key may pay for the business.
      domain.createCheckoutForApi.mockImplementation(async (_context: unknown, _caller: unknown, _body: unknown, options: { checkPromoCode?: () => Promise<void> }) => {
        await options.checkPromoCode?.();
        return { id: checkoutId, plan: "starter", interval: "monthly", status: "pending", promo_plan: "salons-half-off", checkout_url: null, error: null, paid: false, created_at: "2026-10-22T12:00:00.000Z", updated_at: "2026-10-22T12:00:00.000Z" };
      });
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(promo) }))).status).toBe(202);
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), promo, { available: true, checkPromoCode: expect.any(Function), checkLimit: expect.any(Function) });
      // The person the key acts for shares their dashboard's hour, however many businesses and keys they have.
      expect(invites.limit).toHaveBeenLastCalledWith([
        ["promo-code", "business-hour", "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", 10, 3_600, "rate_limit_business_hour"],
        ["promo-code", "user-hour", "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f", 20, 3_600, "rate_limit_user_hour"],
        ["promo-code", "key-hour", "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", 20, 3_600, "rate_limit_key_hour"],
      ]);
      // A plan checkout tries no code.
      invites.limit.mockClear();
      domain.readPolarProductLinks.mockImplementation(async () => polarProductLinks({ plans: [], prices: [] }, process.env));
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) }));
      expect(invites.limit).not.toHaveBeenCalled();

      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_business_hour" });
      const limited = await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(promo) }));
      expect(limited.status).toBe(429);
      expect(limited.headers.get("Retry-After")).toMatch(/^\d+$/);
      expect(await limited.json()).toMatchObject({ error: { code: "rate_limited", message: expect.stringContaining("A business can try 10 codes an hour") } });
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_key_hour" });
      const keyLimited = await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(promo) }));
      expect(keyLimited.status).toBe(429);
      expect(await keyLimited.json()).toMatchObject({ error: { code: "rate_limited", message: expect.stringContaining("A key can try 20 codes an hour") } });
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_user_hour" });
      const personLimited = await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(promo) }));
      expect(await personLimited.json()).toMatchObject({ error: { code: "rate_limited", message: expect.stringContaining("The person this key acts for can try 20 codes an hour") } });
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "promo", interval: "monthly" }) }))).status).toBe(400);

      // A platform key's hour spans every business it reaches.
      const operator = platformKey();
      vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([operator.entry]));
      const asOperator = (businessId: string) => new Request("https://app.example.com/api/v1/billing/checkout", { method: "POST", body: JSON.stringify(promo), headers: { authorization: `Bearer ${operator.key}`, "LobbyStack-Business": businessId } });
      invites.limit.mockClear();
      expect((await v1.createCheckout(asOperator("5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f"))).status).toBe(202);
      expect((await v1.createCheckout(asOperator("7c2e4a1b-9d3f-4e5a-8b6c-1d2e3f4a5b6c"))).status).toBe(202);
      expect(invites.limit).toHaveBeenCalledTimes(2);
      expect(invites.limit).toHaveBeenNthCalledWith(1, [
        ["promo-code", "business-hour", "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", 10, 3_600, "rate_limit_business_hour"],
        ["promo-code", "user-hour", "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f", 20, 3_600, "rate_limit_user_hour"],
        ["promo-code", "key-hour", `platform:${operator.entry.id}`, 20, 3_600, "rate_limit_key_hour"],
      ]);
      expect(invites.limit).toHaveBeenNthCalledWith(2, [
        ["promo-code", "business-hour", "7c2e4a1b-9d3f-4e5a-8b6c-1d2e3f4a5b6c", 10, 3_600, "rate_limit_business_hour"],
        ["promo-code", "user-hour", "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f", 20, 3_600, "rate_limit_user_hour"],
        ["promo-code", "key-hour", `platform:${operator.entry.id}`, 20, 3_600, "rate_limit_key_hour"],
      ]);

      vi.stubEnv("POLAR_ACCESS_TOKEN", "");
      await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(promo) }));
      expect(domain.createCheckoutForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), promo, { available: false, checkPromoCode: expect.any(Function), checkLimit: expect.any(Function) });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("counts each new checkout against the dashboard's hour for the business and for the person it is made out to", async () => {
    vi.stubEnv("POLAR_ACCESS_TOKEN", "polar-token");
    vi.stubEnv("POLAR_ORGANIZATION_ID", "org");
    vi.stubEnv("POLAR_PRO_MONTHLY_PRODUCT_ID", "prod_pro_monthly");
    domain.readPolarProductLinks.mockImplementation(async () => polarProductLinks({ plans: [], prices: [] }, process.env));
    try {
      const plan = { plan: "pro", interval: "monthly" };
      // The domain asks only before it makes a request, with the payer it chose.
      domain.createCheckoutForApi.mockImplementation(async (_context: unknown, caller: { businessId: string }, _body: unknown, options: { checkLimit?: (subject: { businessId: string; userId: string }) => Promise<void> }) => {
        await options.checkLimit?.({ businessId: caller.businessId, userId: "payer" });
        return { id: checkoutId, plan: "pro", interval: "monthly", status: "pending", checkout_url: null, error: null, paid: false, created_at: "2026-10-24T12:00:00.000Z", updated_at: "2026-10-24T12:00:00.000Z" };
      });
      invites.limit.mockClear();
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(plan) }))).status).toBe(202);
      expect(invites.limit).toHaveBeenCalledExactlyOnceWith([
        ["billing-checkout", "business-hour", "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", 10, 3_600, "rate_limit_business_hour"],
        ["billing-checkout", "user-hour", "payer", 20, 3_600, "rate_limit_user_hour"],
      ]);
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_business_hour" });
      const limited = await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(plan) }));
      expect(limited.status).toBe(429);
      expect(limited.headers.get("Retry-After")).toMatch(/^\d+$/);
      expect(await limited.json()).toMatchObject({ error: { code: "rate_limited", message: expect.stringContaining("Too many checkouts. A business can start 10 an hour") } });
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_user_hour" });
      expect(await (await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(plan) }))).json()).toMatchObject({ error: { message: expect.stringContaining("can have 20 started an hour across businesses") } });
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 503, reason: "rate_limit_unavailable" });
      expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify(plan) }))).status).toBe(503);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lets only an operator's platform key issue, list and revoke promo codes", async () => {
    const codeId = "7b2c3d4e-5f60-4718-9a2b-3c4d5e6f7a8b";
    const code = { id: codeId, code: "ALLO-7K2Q-PX9M", plan: "pro_launch", business_id: null, max_uses: 5, uses: 0, expires_at: "2026-12-31T00:00:00.000Z", status: "active", note: null, link: "https://demo.alloplace.com/signup?promo=ALLO-7K2Q-PX9M", key_id: "x", partner: "lobbystack", created_at: "2026-10-22T12:00:00.000Z", revoked_at: null };
    const body = { plan: "pro_launch", max_uses: 5, expires_at: "2026-12-31T00:00:00Z" };
    const revoke = (request: Request, id = codeId) => v1.revokeBillingCode(request, { params: Promise.resolve({ code_id: id }) });
    // A per-business key, even with billing:manage, is refused: codes belong to no one business.
    expect((await v1.createBillingCode(call("/billing/codes", { method: "POST", body: JSON.stringify(body) }))).status).toBe(403);
    expect((await v1.listBillingCodes(call("/billing/codes"))).status).toBe(403);
    expect((await revoke(call(`/billing/codes/${codeId}`, { method: "DELETE" }))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    vi.stubEnv("APP_BASE_URL", "https://demo.alloplace.com");
    try {
      const as = (key: string, path: string, init: RequestInit = {}) => new Request(`https://app.example.com/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, ...(init.headers ?? {}) } });
      const partnerCreate = await v1.createBillingCode(as(partner.key, "/billing/codes", { method: "POST", body: JSON.stringify(body) }));
      expect(partnerCreate.status).toBe(403);
      expect(await partnerCreate.json()).toMatchObject({ error: { message: expect.stringContaining("manage promo codes") } });
      expect(domain.createBillingCodeForApi).not.toHaveBeenCalled();

      domain.createBillingCodeForApi.mockResolvedValueOnce({ code, replayed: false });
      const created = await v1.createBillingCode(as(operator.key, "/billing/codes", { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": "code-1" } }));
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ data: code });
      expect(domain.createBillingCodeForApi).toHaveBeenLastCalledWith(expect.anything(), { caller: { platformKeyId: operator.entry.id, partnerId: "lobbystack" }, idempotencyKey: "code-1", body, brandName: expect.any(String), baseUrl: "https://demo.alloplace.com" });
      domain.createBillingCodeForApi.mockResolvedValueOnce({ code, replayed: true });
      expect((await v1.createBillingCode(as(operator.key, "/billing/codes", { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": "code-1" } }))).headers.get("Idempotent-Replayed")).toBe("true");
      // A code anyone may enter without a limit and an end never reaches the domain.
      const calls = domain.createBillingCodeForApi.mock.calls.length;
      expect((await v1.createBillingCode(as(operator.key, "/billing/codes", { method: "POST", body: JSON.stringify({ plan: "pro_launch" }) }))).status).toBe(400);
      expect(domain.createBillingCodeForApi.mock.calls.length).toBe(calls);

      expect((await v1.listBillingCodes(as(operator.key, "/billing/codes?plan=pro_launch&limit=5"))).status).toBe(200);
      expect(domain.listBillingCodesForApi).toHaveBeenLastCalledWith(expect.anything(), { limit: 5, plan: "pro_launch", businessId: undefined, baseUrl: "https://demo.alloplace.com" });
      expect((await v1.listBillingCodes(as(operator.key, "/billing/codes?business_id=nope"))).status).toBe(400);

      domain.revokeBillingCodeForApi.mockResolvedValueOnce({ ...code, status: "revoked", revoked_at: "2026-10-22T13:00:00.000Z" });
      const revoked = await revoke(as(operator.key, `/billing/codes/${codeId}`, { method: "DELETE" }));
      expect(revoked.status).toBe(200);
      expect(domain.revokeBillingCodeForApi).toHaveBeenLastCalledWith(expect.anything(), { codeId, baseUrl: "https://demo.alloplace.com" });
      expect((await revoke(as(operator.key, "/billing/codes/x", { method: "DELETE" }), "x")).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lets only an operator's platform key read and apply the billing catalog", async () => {
    const billingFile = JSON.parse(readFileSync(new URL("../../../../../brands/alloplace/billing.json", import.meta.url), "utf8"));
    const apply = (key: string, body: unknown, headers: Record<string, string> = {}) => v1.applyBillingCatalog(new Request("https://app.example.com/api/v1/billing/catalog/runs", { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${key}`, ...headers } }));
    const get = (key: string, path = "/billing/catalog") => new Request(`https://app.example.com/api/v1${path}`, { headers: { authorization: `Bearer ${key}` } });
    const run = { id: "6a1f2b3c-4d5e-4f60-8a71-9b82c3d4e5f6", kind: "catalog", status: "applied", brand: "alloplace", ver: 1, hash: "a".repeat(64), prev_hash: null, code_hash: "a".repeat(64), changes: [], problems: [], blocked_by: [], polar_env: null, polar_org: null, key_id: "x", partner: "lobbystack", started_at: "2026-10-21T08:00:00.000Z", ended_at: "2026-10-21T08:00:00.100Z" };
    // A per-business key, even with billing:manage, is refused: the catalog belongs to no one business.
    expect((await v1.getBillingCatalog(call("/billing/catalog"))).status).toBe(403);
    expect((await v1.applyBillingCatalog(call("/billing/catalog/runs", { method: "POST", body: JSON.stringify({ brand: "alloplace", billing_file: billingFile }), headers: { "Idempotency-Key": "k" } }))).status).toBe(403);
    expect((await v1.listBillingCatalogRuns(call("/billing/catalog/runs"))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    const unscoped = generatePlatformKey({ name: "Onboarding", partner: "lobbystack", ownerEmail: "ops@example.com", access: "all", scopes: ["businesses:create"] });
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry, unscoped.entry]));
    try {
      // So is a partner's platform key, and an operator key without billing:manage.
      const partnerGet = await v1.getBillingCatalog(get(partner.key));
      expect(partnerGet.status).toBe(403);
      expect(await partnerGet.json()).toMatchObject({ error: { code: "forbidden", message: expect.stringContaining("manage the billing catalog") } });
      expect((await apply(partner.key, { brand: "alloplace", billing_file: billingFile }, { "Idempotency-Key": "k" })).status).toBe(403);
      expect((await v1.listBillingCatalogRuns(get(partner.key, "/billing/catalog/runs"))).status).toBe(403);
      const unscopedGet = await v1.getBillingCatalog(get(unscoped.key));
      expect(unscopedGet.status).toBe(403);
      expect(await unscopedGet.json()).toMatchObject({ error: { code: "insufficient_scope" } });
      expect(domain.getBillingCatalogForApi).not.toHaveBeenCalled();
      expect(domain.applyBillingCatalogForApi).not.toHaveBeenCalled();
      expect(domain.listBillingCatalogRunsForApi).not.toHaveBeenCalled();

      // The operator's key reads the catalog of the brand this deployment shows.
      domain.getBillingCatalogForApi.mockResolvedValue({ brand: "lobbystack", plans: [] });
      const catalog = await v1.getBillingCatalog(get(operator.key));
      expect(catalog.status).toBe(200);
      expect(await catalog.json()).toEqual({ data: { brand: "lobbystack", plans: [] } });
      // With the Polar settings this process runs with.
      expect(domain.getBillingCatalogForApi).toHaveBeenCalledWith(expect.anything(), { deployment: { brand: expect.any(String), polar: { env: "sandbox", org: "org_test", secretSha256: null, productVars: {} } } });
      expect(domain.billingCatalogDeployment).toHaveBeenLastCalledWith(expect.any(String), process.env);

      // A dry run answers 200 and needs no key; the domain decides what a real apply without one gets.
      domain.applyBillingCatalogForApi.mockResolvedValueOnce({ run: { ...run, id: null, status: "preview" }, replayed: false, status: 200 });
      const preview = await apply(operator.key, { brand: "alloplace", billing_file: billingFile, dry_run: true });
      expect(preview.status).toBe(200);
      expect(await preview.json()).toMatchObject({ data: { id: null, status: "preview" } });
      expect(domain.applyBillingCatalogForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ caller: { platformKeyId: operator.entry.id, partnerId: "lobbystack" }, idempotencyKey: null, body: expect.objectContaining({ brand: "alloplace", dry_run: true }) }));

      domain.applyBillingCatalogForApi.mockResolvedValueOnce({ run, replayed: false, status: 201 });
      const applied = await apply(operator.key, { brand: "alloplace", billing_file: billingFile }, { "Idempotency-Key": "seed-1" });
      expect(applied.status).toBe(201);
      expect(applied.headers.get("Idempotent-Replayed")).toBeNull();
      expect(domain.applyBillingCatalogForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ idempotencyKey: "seed-1" }));
      domain.applyBillingCatalogForApi.mockResolvedValueOnce({ run, replayed: true, status: 201 });
      const replayed = await apply(operator.key, { brand: "alloplace", billing_file: billingFile }, { "Idempotency-Key": "seed-1" });
      expect(replayed.status).toBe(201);
      expect(replayed.headers.get("Idempotent-Replayed")).toBe("true");

      // A refusal lists each reason with its code.
      domain.applyBillingCatalogForApi.mockRejectedValueOnce(new PublicApiError(409, "conflict", "The billing.json can't be applied: brand_mismatch, plan_frozen.", [{ path: "brand", message: "Wrong brand.", code: "brand_mismatch" }, { path: "billing_file.plans.pro", message: "Frozen.", code: "plan_frozen" }]));
      const refused = await apply(operator.key, { brand: "alloplace", billing_file: billingFile }, { "Idempotency-Key": "seed-2" });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ error: { code: "conflict", details: [{ path: "brand", code: "brand_mismatch" }, { path: "billing_file.plans.pro", code: "plan_frozen" }] } });

      // A file that breaks the schema never reaches the domain, and names the field.
      const calls = domain.applyBillingCatalogForApi.mock.calls.length;
      const broken = await apply(operator.key, { brand: "alloplace", billing_file: { ...billingFile, plans: { ...billingFile.plans, Pro_Launch: { tier: "pro" } } } }, { "Idempotency-Key": "seed-3" });
      expect(broken.status).toBe(400);
      expect(JSON.stringify(await broken.json())).toContain("billing_file.plans");
      expect((await apply(operator.key, { brand: "alloplace" }, { "Idempotency-Key": "seed-4" })).status).toBe(400);
      expect(domain.applyBillingCatalogForApi.mock.calls.length).toBe(calls);

      expect((await v1.listBillingCatalogRuns(get(operator.key, "/billing/catalog/runs?kind=catalog&limit=5"))).status).toBe(200);
      expect(domain.listBillingCatalogRunsForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ kind: "catalog", limit: 5 }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lets only an operator's platform key link Polar's products to the catalog", async () => {
    const body = { brand: "alloplace", hash: "a".repeat(64), polar_env: "sandbox", polar_org: "org_test", plans: [{ code: "pro", terms_hash: "b".repeat(64), polar_disc: null, prices: [{ period: "monthly", currency: "cad", polar_id: "prod_1" }] }] };
    const link = (key: string, value: unknown, headers: Record<string, string> = {}) => v1.linkBillingCatalog(new Request("https://app.example.com/api/v1/billing/catalog/polar-links", { method: "POST", body: JSON.stringify(value), headers: { authorization: `Bearer ${key}`, ...headers } }));
    const run = { id: "6a1f2b3c-4d5e-4f60-8a71-9b82c3d4e5f6", kind: "polar", status: "applied", brand: "alloplace", ver: 1, hash: "a".repeat(64), prev_hash: null, code_hash: "a".repeat(64), changes: [], problems: [], blocked_by: [], polar_env: "sandbox", polar_org: "org_test", key_id: "x", partner: "lobbystack", started_at: "2026-10-21T08:00:00.000Z", ended_at: "2026-10-21T08:00:00.100Z" };
    expect((await v1.linkBillingCatalog(call("/billing/catalog/polar-links", { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": "k" } }))).status).toBe(403);
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    const operator = platformKey();
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry, operator.entry]));
    try {
      expect((await link(partner.key, body, { "Idempotency-Key": "k" })).status).toBe(403);
      expect(domain.linkBillingCatalogForApi).not.toHaveBeenCalled();

      domain.linkBillingCatalogForApi.mockResolvedValueOnce({ run: { ...run, id: null, status: "preview" }, replayed: false, status: 200 });
      const preview = await link(operator.key, { ...body, dry_run: true });
      expect(preview.status).toBe(200);
      expect(domain.linkBillingCatalogForApi).toHaveBeenLastCalledWith(expect.anything(), { caller: { platformKeyId: operator.entry.id, partnerId: "lobbystack" }, idempotencyKey: null, body: { ...body, dry_run: true }, deployment: { brand: expect.any(String), polar: expect.objectContaining({ org: "org_test" }) } });

      domain.linkBillingCatalogForApi.mockResolvedValueOnce({ run, replayed: true, status: 201 });
      const replayed = await link(operator.key, body, { "Idempotency-Key": "link-1" });
      expect(replayed.status).toBe(201);
      expect(replayed.headers.get("Idempotent-Replayed")).toBe("true");
      expect(await replayed.json()).toMatchObject({ data: { kind: "polar", status: "applied" } });

      // A link that breaks the schema never reaches the domain.
      const calls = domain.linkBillingCatalogForApi.mock.calls.length;
      expect((await link(operator.key, { ...body, polar_env: "live" }, { "Idempotency-Key": "link-2" })).status).toBe(400);
      expect((await link(operator.key, { ...body, plans: [{ ...body.plans[0], prices: [] }] }, { "Idempotency-Key": "link-3" })).status).toBe(400);
      expect(domain.linkBillingCatalogForApi.mock.calls.length).toBe(calls);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("needs billing:manage", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write"] });
    expect((await v1.getBilling(call("/billing"))).status).toBe(403);
    expect((await v1.createCheckout(call("/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) }))).status).toBe(403);
    expect(domain.getBillingForApi).not.toHaveBeenCalled();
    expect(domain.createCheckoutForApi).not.toHaveBeenCalled();
  });
});

describe("phone numbers", () => {
  const actingUserId = "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f";
  const numberId = "8c2b7f4e-1d3a-4e5b-9c6d-0e1f2a3b4c5d";
  const claimId = "4e5f6a7b-8c9d-4e0f-a1b2-c3d4e5f6a7b8";
  const offer = { phone_number: "+14165550123", country: "CA", kind: "local", locality: "Toronto", region: "ON", capabilities: { voice: true, sms: true }, offer_token: "signed-offer", expires_at: "2026-10-11T12:05:00.000Z" };
  const claim = { id: claimId, status: "pending", phone_number: "+14165550123", phone_number_id: null, replaces_phone_number_id: null, error: null, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const search = (body: unknown) => v1.searchPhoneNumbers(call("/phone-numbers/search", { method: "POST", body: JSON.stringify(body) }));
  const claimWith = (body: unknown, headers: Record<string, string> = { "Idempotency-Key": "claim-1" }) => v1.createPhoneNumberClaim(call("/phone-numbers/claims", { method: "POST", headers, body: JSON.stringify(body) }));

  it("searches as the account the key acts as, counting against that account's limit just before the carrier is asked", async () => {
    // As the domain does: its checks first, then beforeSearch, then the carrier.
    const asked = vi.fn();
    domain.searchPhoneNumbersForApi.mockImplementation(async (...args: unknown[]) => {
      await (args[3] as { beforeSearch?: () => Promise<void> }).beforeSearch?.();
      asked();
      return [offer];
    });
    const response = await search({ area_code: "416", limit: 5 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [offer], next_cursor: null, has_more: false });
    expect(numbers.searchLimit).toHaveBeenCalledWith({ userId: actingUserId, initial: false });
    expect(domain.searchPhoneNumbersForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { area_code: "416", limit: 5 }, { userId: actingUserId, provider: numbers.provider, claimTokenSecret: "number-claim-secret", beforeSearch: expect.any(Function) });

    numbers.searchLimit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_user" });
    const limited = await search({});
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(limited.headers.get("retry-after"))).toBeLessThanOrEqual(600);
    numbers.searchLimit.mockResolvedValueOnce({ allowed: false, status: 503, reason: "rate_limit_unavailable" });
    const unavailable = await search({});
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("retry-after")).toBe("5");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("checks the search before it counts against the limit", async () => {
    for (const bad of [{ country: "FR" }, { kind: "mobile" }, { area_code: "41a" }, { limit: 0 }, { limit: 21 }, { replaces: "x" }, { areaCode: "416" }]) {
      expect((await search(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(numbers.searchLimit).not.toHaveBeenCalled();
    expect(domain.searchPhoneNumbersForApi).not.toHaveBeenCalled();
  });

  it("answers 503 phone_numbers_unavailable without Twilio, before the search counts against the limit", async () => {
    numbers.twilio = false;
    try {
      const response = await search({ country: "US" });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: { code: "phone_numbers_unavailable" } });
      expect(numbers.searchLimit).not.toHaveBeenCalled();
      expect(domain.searchPhoneNumbersForApi).not.toHaveBeenCalled();
    } finally {
      numbers.twilio = true;
    }
  });

  it("claims an offer only with an Idempotency-Key, as the account the key acts as", async () => {
    domain.claimPhoneNumberForApi.mockResolvedValue(claim);
    expect((await claimWith({ offer_token: "signed-offer" }, {})).status).toBe(400);
    expect((await claimWith({ offer_token: "" })).status).toBe(400);
    const response = await claimWith({ offer_token: "signed-offer" });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ data: claim });
    expect(domain.claimPhoneNumberForApi).toHaveBeenCalledTimes(1);
    expect(domain.claimPhoneNumberForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { offerToken: "signed-offer" }, { userId: actingUserId, claimTokenSecret: "number-claim-secret" });
  });

  it("replaces a number with a replacement offer", async () => {
    domain.claimPhoneNumberForApi.mockResolvedValue({ ...claim, replaces_phone_number_id: numberId });
    const replace = (id: string, headers: Record<string, string> = { "Idempotency-Key": "replace-1" }) => v1.replacePhoneNumber(call(`/phone-numbers/${id}/replace`, { method: "POST", headers, body: JSON.stringify({ offer_token: "signed-offer" }) }), { params: Promise.resolve({ phone_number_id: id }) });
    expect((await replace(numberId)).status).toBe(202);
    expect(domain.claimPhoneNumberForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { offerToken: "signed-offer", replaces: numberId }, { userId: actingUserId, claimTokenSecret: "number-claim-secret" });
    expect((await replace("x")).status).toBe(400);
    expect((await replace(numberId, {})).status).toBe(400);
    expect(domain.claimPhoneNumberForApi).toHaveBeenCalledTimes(1);
    // The same key and body sent to another number is a different request, so it can't replay this one.
    const otherId = "9d3c8a5f-2e4b-4f6c-8d7e-1f2a3b4c5d6e";
    await replace(otherId);
    const hashes = domain.runIdempotent.mock.calls.map(([, , hash]) => hash);
    expect(hashes.at(-1)).not.toBe(hashes[0]);
  });

  it("lists numbers, reads claims and releases a number", async () => {
    const number = { id: numberId, phone_number: "+14165550123", status: "active", release_scheduled_at: null, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
    domain.listPhoneNumbersForApi.mockResolvedValue([number]);
    expect(await (await v1.listPhoneNumbers(call("/phone-numbers"))).json()).toEqual({ data: [number], next_cursor: null, has_more: false });
    domain.getPhoneNumberClaimForApi.mockResolvedValue(claim);
    expect((await v1.getPhoneNumberClaim(call(`/phone-numbers/claims/${claimId}`), { params: Promise.resolve({ claim_id: claimId }) })).status).toBe(200);
    expect((await v1.getPhoneNumberClaim(call("/phone-numbers/claims/x"), { params: Promise.resolve({ claim_id: "x" }) })).status).toBe(400);
    domain.releasePhoneNumberForApi.mockResolvedValue({ ...number, release_scheduled_at: "2026-10-11T12:01:00.000Z" });
    const released = await v1.releasePhoneNumber(call(`/phone-numbers/${numberId}`, { method: "DELETE" }), { params: Promise.resolve({ phone_number_id: numberId }) });
    expect(released.status).toBe(202);
    expect(domain.releasePhoneNumberForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), numberId);
  });

  it("needs phone_numbers:manage", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write", "billing:manage"] });
    expect((await search({})).status).toBe(403);
    expect((await claimWith({ offer_token: "signed-offer" })).status).toBe(403);
    expect((await v1.listPhoneNumbers(call("/phone-numbers"))).status).toBe(403);
    expect(domain.searchPhoneNumbersForApi).not.toHaveBeenCalled();
    expect(domain.claimPhoneNumberForApi).not.toHaveBeenCalled();
    expect(domain.listPhoneNumbersForApi).not.toHaveBeenCalled();
  });
});

describe("onboarding", () => {
  const onboarding = { stage: "website", complete: false, checklist: [{ id: "greeting", status: "missing", required: true }], missing: ["greeting"] };
  const complete = (body: unknown, init: RequestInit = {}) => v1.completeOnboarding(call("/onboarding/complete", { method: "POST", body: JSON.stringify(body), ...init }));

  it("reads progress and skips setup steps", async () => {
    domain.getOnboardingForApi.mockResolvedValue(onboarding);
    expect(await (await v1.getOnboarding(call("/onboarding"))).json()).toEqual({ data: onboarding });
    domain.updateOnboardingForApi.mockResolvedValue(onboarding);
    expect((await v1.updateOnboarding(call("/onboarding", { method: "PATCH", body: JSON.stringify({ skip_steps: ["test_call", "full_site_read"] }) }))).status).toBe(200);
    expect(domain.updateOnboardingForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { skip_steps: ["test_call", "full_site_read"] });
    for (const bad of [{}, { skip_steps: ["greeting"] }, { skip_steps: "test_call" }, { skip_steps: [], extra: true }]) {
      expect((await v1.updateOnboarding(call("/onboarding", { method: "PATCH", body: JSON.stringify(bad) }))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.updateOnboardingForApi).toHaveBeenCalledTimes(1);
  });

  it("finishes onboarding, crediting a referral only through the app's own database role", async () => {
    domain.completeOnboardingForApi.mockResolvedValue({ ...onboarding, stage: "complete", complete: true, missing: [] });
    expect((await complete({ source: "podcast", skip_number: true })).status).toBe(200);
    expect(domain.completeOnboardingForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { source: "podcast", skip_number: true }, { attribution: undefined });
    expect(domain.resolveActingUserId).not.toHaveBeenCalled();
    expect((await complete({ referral_code: "friend" })).status).toBe(200);
    expect(domain.completeOnboardingForApi).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { referral_code: "friend" }, { attribution: { context: appContext, referredUserId: "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f" } });
    for (const bad of [{ source: "x".repeat(121) }, { skip_number: "yes" }, { referral_code: "" }, { stage: "complete" }]) {
      expect((await complete(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.completeOnboardingForApi).toHaveBeenCalledTimes(2);
  });

  it("keeps platform keys from crediting referrals", async () => {
    const partner = generatePlatformKey({ name: "Partner", partner: "acme", ownerEmail: "ops@acme.example", access: "partner" });
    vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([partner.entry]));
    try {
      const response = await v1.completeOnboarding(new Request("https://app.example.com/api/v1/onboarding/complete", { method: "POST", headers: { authorization: `Bearer ${partner.key}`, "LobbyStack-Business": "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }, body: JSON.stringify({ referral_code: "acme" }) }));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "referral_code" }] } });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(domain.completeOnboardingForApi).not.toHaveBeenCalled();
  });

  it("reads with business:read and changes with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    domain.getOnboardingForApi.mockResolvedValue(onboarding);
    expect((await v1.getOnboarding(call("/onboarding"))).status).toBe(200);
    expect((await complete({})).status).toBe(403);
    expect((await v1.updateOnboarding(call("/onboarding", { method: "PATCH", body: JSON.stringify({ skip_steps: [] }) }))).status).toBe(403);
    expect(domain.completeOnboardingForApi).not.toHaveBeenCalled();
  });
});

describe("team", () => {
  const actingUserId = "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f";
  const membershipId = "8c2b7f4e-1d3a-4e5b-9c6d-0e1f2a3b4c5d";
  const invitation = { id: "4e5f6a7b-8c9d-4e0f-a1b2-c3d4e5f6a7b8", email: "sam@example.com", role: "scheduler", status: "pending", transfers_ownership: false, expires_at: "2026-10-18T12:00:00.000Z", created_at: "2026-10-11T12:00:00.000Z" };
  const post = (path: string, body: unknown, headers: Record<string, string> = { "Idempotency-Key": `key-${path}` }) => call(path, { method: "POST", headers, body: JSON.stringify(body) });
  // As the domain does: the request is checked first, then beforeSend counts it.
  const sends = async (...args: unknown[]) => { await (args[3] as { beforeSend?: () => Promise<void> }).beforeSend?.(); return invitation; };

  it("reads the team", async () => {
    const team = { members: [{ id: membershipId, user_id: actingUserId, name: "Sam", email: "sam@example.com", role: "business_owner", joined_at: "2026-10-11T12:00:00.000Z" }], invitations: [invitation] };
    domain.getTeamForApi.mockResolvedValue(team);
    expect(await (await v1.getTeam(call("/team"))).json()).toEqual({ data: team });
  });

  it("invites as the account the key acts as, within its invitation limit", async () => {
    domain.createTeamInvitationForApi.mockImplementation(sends);
    expect((await v1.createTeamInvitation(post("/team/invitations", { email: "sam@example.com", role: "scheduler" }, {}))).status).toBe(400);
    const response = await v1.createTeamInvitation(post("/team/invitations", { email: "sam@example.com", role: "scheduler" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: invitation });
    expect(domain.createTeamInvitationForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { email: "sam@example.com", role: "scheduler" }, { userId: actingUserId, beforeSend: expect.any(Function) });
    expect(invites.limit).toHaveBeenCalledWith([["team-invite", "user-hour", actingUserId, 20, 3_600, "rate_limit_user_hour"]]);
    invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_user_hour" });
    const limited = await v1.createTeamInvitation(post("/team/invitations", { email: "kai@example.com", role: "viewer" }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    for (const bad of [{ email: "sam@example.com", role: "business_owner" }, { role: "viewer" }, { email: "sam@example.com", role: "viewer", name: "Sam" }]) {
      expect((await v1.createTeamInvitation(post("/team/invitations", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.createTeamInvitationForApi).toHaveBeenCalledTimes(2);
  });

  it("revokes invitations and changes or removes members by id", async () => {
    const revoked = await v1.revokeTeamInvitation(call(`/team/invitations/${invitation.id}`, { method: "DELETE" }), { params: Promise.resolve({ invitation_id: invitation.id }) });
    expect(await revoked.json()).toEqual({ data: { id: invitation.id, deleted: true } });
    domain.updateTeamMemberForApi.mockResolvedValue({ id: membershipId, role: "viewer" });
    expect((await v1.updateTeamMember(call(`/team/members/${membershipId}`, { method: "PATCH", body: JSON.stringify({ role: "viewer" }) }), { params: Promise.resolve({ membership_id: membershipId }) })).status).toBe(200);
    expect(domain.updateTeamMemberForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), membershipId, { role: "viewer" });
    expect((await v1.updateTeamMember(call(`/team/members/${membershipId}`, { method: "PATCH", body: JSON.stringify({ role: "business_owner" }) }), { params: Promise.resolve({ membership_id: membershipId }) })).status).toBe(400);
    expect((await v1.removeTeamMember(call(`/team/members/${membershipId}`, { method: "DELETE" }), { params: Promise.resolve({ membership_id: membershipId }) })).status).toBe(200);
    expect((await v1.removeTeamMember(call("/team/members/x", { method: "DELETE" }), { params: Promise.resolve({ membership_id: "x" }) })).status).toBe(400);
    expect(domain.removeTeamMemberForApi).toHaveBeenCalledTimes(1);
  });

  it("hands the business over with a claim link, under the same limit", async () => {
    domain.createClaimLinkForApi.mockImplementation(async (...args: unknown[]) => ({ invitation: { ...(await sends(...args)), role: "business_owner", transfers_ownership: true }, url: "https://app.example.com/accept-invite?token=t" }));
    expect((await v1.createClaimLink(post("/team/claim-link", { email: "owner@example.com" }, {}))).status).toBe(400);
    const response = await v1.createClaimLink(post("/team/claim-link", { email: "owner@example.com" }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { invitation: { role: "business_owner", transfers_ownership: true }, url: expect.stringContaining("accept-invite") } });
    expect(domain.createClaimLinkForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { email: "owner@example.com" }, { userId: actingUserId, beforeSend: expect.any(Function) });
    expect(invites.limit).toHaveBeenCalledTimes(1);
  });

  it("needs team:manage", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write"] });
    expect((await v1.getTeam(call("/team"))).status).toBe(403);
    expect((await v1.createClaimLink(post("/team/claim-link", { email: "owner@example.com" }))).status).toBe(403);
    expect(domain.getTeamForApi).not.toHaveBeenCalled();
    expect(domain.createClaimLinkForApi).not.toHaveBeenCalled();
  });
});

describe("notification preferences", () => {
  const actingUserId = "6a1f0c2d-8e3b-4c5d-9e6f-7a8b9c0d1e2f";
  const settings = { email_enabled: true, sms_enabled: false, events: { voice_message: { email: true, sms: false } }, daily_summary: { enabled: false, send_time: null }, sms: { available: false, unavailable_reason: "consent_required" } };
  const update = (body: unknown) => v1.updateNotificationPreferences(call("/notification-preferences", { method: "PATCH", body: JSON.stringify(body) }));

  it("reads and changes the alerts of the account the key acts as, with the dashboard's database role", async () => {
    domain.getNotificationPreferencesForApi.mockResolvedValue(settings);
    expect(await (await v1.getNotificationPreferences(call("/notification-preferences"))).json()).toEqual({ data: settings });
    expect(domain.getNotificationPreferencesForApi).toHaveBeenCalledWith(appContext, expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), { userId: actingUserId, phoneVerified: true });
    expect(phones.verified).toHaveBeenCalledWith(actingUserId);

    domain.updateNotificationPreferencesForApi.mockResolvedValue(settings);
    const change = { email_enabled: false, events: { voice_message: { email: false } }, daily_summary: { enabled: true, send_time: "08:30" } };
    expect((await update(change)).status).toBe(200);
    expect(domain.updateNotificationPreferencesForApi).toHaveBeenCalledWith(appContext, expect.anything(), change, { userId: actingUserId, phoneVerified: true });
    for (const bad of [{ events: { ai_reply_failed: { email: false } } }, { events: { voice_message: { push: true } } }, { daily_summary: { send_time: "8:30" } }, { daily_summary: { send_time: "24:00" } }, { email_enabled: "no" }, { sms_consent: true }]) {
      expect((await update(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.updateNotificationPreferencesForApi).toHaveBeenCalledTimes(1);
  });

  it("reads with business:read and changes with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    domain.getNotificationPreferencesForApi.mockResolvedValue(settings);
    expect((await v1.getNotificationPreferences(call("/notification-preferences"))).status).toBe(200);
    expect((await update({ email_enabled: false })).status).toBe(403);
    expect(domain.updateNotificationPreferencesForApi).not.toHaveBeenCalled();
  });
});

describe("calendars", () => {
  const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
  const connectionId = "8c9d0e1f-2a3b-4c4d-8e5f-6a7b8c9d0e1f";
  const connection = { id: connectionId, provider: "google", account_id: "1234", calendar_id: null, staff_id: null, status: "connected", sync_error: null, last_synced_at: null, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const google = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://app.lobbystack.example/api/calendar/google/callback", ENCRYPTION_KEY: "calendar-test-key" };
  const setGoogle = (configured: boolean) => { for (const [name, value] of Object.entries(google)) vi.stubEnv(name, configured ? value : ""); };
  const params = (id = connectionId) => ({ params: Promise.resolve({ connection_id: id }) });
  const connect = () => v1.createCalendarConnectLink(call("/calendars/google/connect", { method: "POST" }));
  const update = (body: unknown, id = connectionId) => v1.updateCalendarConnection(call(`/calendars/${id}`, { method: "PATCH", body: JSON.stringify(body) }), params(id));
  const remove = () => v1.deleteCalendarConnection(call(`/calendars/${connectionId}`, { method: "DELETE" }), params());
  afterEach(() => vi.unstubAllEnvs());

  it("hands out a signed link to the dashboard's connect page where Google Calendar is set up", async () => {
    setGoogle(false);
    expect(await (await connect()).json()).toMatchObject({ error: { code: "forbidden" } });
    expect(domain.createCalendarConnectLinkForApi).not.toHaveBeenCalled();
    setGoogle(true);
    // The link is signed with the dashboard's auth secret.
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(await (await connect()).json()).toMatchObject({ error: { code: "forbidden" } });
    expect(domain.createCalendarConnectLinkForApi).not.toHaveBeenCalled();
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.example/dashboard");
    vi.stubEnv("BETTER_AUTH_SECRET", "link-test-secret");
    domain.createCalendarConnectLinkForApi.mockImplementation(async (_context: unknown, _caller: unknown, options: { link: (input: { businessId: string }) => { url: string; expiresAt: Date } }) => {
      const { url, expiresAt } = options.link({ businessId });
      return { url, expires_at: expiresAt.toISOString() };
    });
    const response = await connect();
    expect(response.status).toBe(201);
    const url = new URL(((await response.json()) as { data: { url: string } }).data.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://app.lobbystack.example/api/calendar/google/connect");
    expect(url.searchParams.get("businessId")).toBe(businessId);
    expect(verifyCalendarConnectLinkToken(url.searchParams.get("token")!)).toMatchObject({ businessId });
  });

  it("lists connections and an account's calendars, and checks changes before the domain sees them", async () => {
    domain.listCalendarConnectionsForApi.mockResolvedValue([connection]);
    expect(await (await v1.listCalendarConnections(call("/calendars"))).json()).toEqual({ data: [connection], next_cursor: null, has_more: false });
    const calendars = [{ id: "main@example.com", name: "Main", primary: true, writable: true, selected: false }];
    domain.listAccountCalendarsForApi.mockResolvedValue(calendars);
    expect(await (await v1.listAccountCalendars(call(`/calendars/${connectionId}/calendars`), params())).json()).toEqual({ data: calendars, next_cursor: null, has_more: false });
    expect(domain.listAccountCalendarsForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), connectionId, expect.any(Function));
    expect((await v1.listAccountCalendars(call("/calendars/x/calendars"), params("x"))).status).toBe(400);

    domain.updateCalendarConnectionForApi.mockResolvedValue({ ...connection, calendar_id: "main@example.com" });
    expect((await update({ calendar_id: " main@example.com ", staff_id: null })).status).toBe(200);
    expect(domain.updateCalendarConnectionForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), connectionId, { calendar_id: "main@example.com", staff_id: null }, expect.any(Function));
    for (const bad of [{ calendar_id: "" }, { calendar_id: "x".repeat(256) }, { staff_id: "robin" }, { selected_calendar_id: "main@example.com" }]) {
      expect((await update(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await update({ staff_id: null }, "x")).status).toBe(400);
    expect(domain.updateCalendarConnectionForApi).toHaveBeenCalledTimes(1);

    expect(await (await remove()).json()).toEqual({ data: { id: connectionId, deleted: true } });
    expect(domain.deleteCalendarConnectionForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), connectionId);
  });

  it("reaches Google only where it is set up", async () => {
    await v1.listAccountCalendars(call(`/calendars/${connectionId}/calendars`), params());
    const access = domain.listAccountCalendarsForApi.mock.calls[0]![3] as () => unknown;
    setGoogle(false);
    const refused = (() => { try { access(); } catch (error) { return error; } })();
    expect(refused).toMatchObject({ status: 403, code: "forbidden" });
    setGoogle(true);
    expect(access()).toEqual({ decryptToken: expect.any(Function), encryptToken: expect.any(Function), refreshAccessToken: expect.any(Function), listCalendars: expect.any(Function) });
  });

  it("hands out an Outlook link only where the Microsoft variables are set, and its token passes only at Outlook's page", async () => {
    const outlook = { MICROSOFT_CLIENT_ID: "client", MICROSOFT_CLIENT_SECRET: "secret", MICROSOFT_REDIRECT_URI: "https://app.lobbystack.example/api/calendar/microsoft/callback", ENCRYPTION_KEY: "calendar-test-key" };
    const connectOutlook = () => v1.createOutlookCalendarConnectLink(call("/calendars/microsoft/connect", { method: "POST" }));
    setGoogle(true);
    expect(await (await connectOutlook()).json()).toMatchObject({ error: { code: "forbidden", message: "Outlook Calendar isn't available on this deployment." } });
    expect(domain.createCalendarConnectLinkForApi).not.toHaveBeenCalled();
    for (const [name, value] of Object.entries(outlook)) vi.stubEnv(name, value);
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.example");
    vi.stubEnv("BETTER_AUTH_SECRET", "link-test-secret");
    domain.createCalendarConnectLinkForApi.mockImplementation(async (_context: unknown, _caller: unknown, options: { link: (input: { businessId: string }) => { url: string; expiresAt: Date } }) => {
      const { url, expiresAt } = options.link({ businessId });
      return { url, expires_at: expiresAt.toISOString() };
    });
    const response = await connectOutlook();
    expect(response.status).toBe(201);
    expect(domain.createCalendarConnectLinkForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ provider: "microsoft" }));
    const url = new URL(((await response.json()) as { data: { url: string } }).data.url);
    expect(`${url.origin}${url.pathname}`).toBe("https://app.lobbystack.example/api/calendar/microsoft/connect");
    expect(verifyCalendarConnectLinkToken(url.searchParams.get("token")!, "microsoft")).toMatchObject({ businessId });
    expect(verifyCalendarConnectLinkToken(url.searchParams.get("token")!)).toBeNull();
  });

  it("asks an Outlook connection's calendars of Microsoft, only where it is set up", async () => {
    await v1.listAccountCalendars(call(`/calendars/${connectionId}/calendars`), params());
    const access = domain.listAccountCalendarsForApi.mock.calls[0]![3] as (provider?: string) => unknown;
    setGoogle(true);
    const refused = (() => { try { access("microsoft"); } catch (error) { return error; } })();
    expect(refused).toMatchObject({ status: 403, code: "forbidden", message: "Outlook Calendar isn't available on this deployment." });
    vi.stubEnv("MICROSOFT_CLIENT_ID", "client");
    vi.stubEnv("MICROSOFT_CLIENT_SECRET", "secret");
    vi.stubEnv("MICROSOFT_REDIRECT_URI", "https://app.lobbystack.example/api/calendar/microsoft/callback");
    expect(access("microsoft")).toEqual({ decryptToken: expect.any(Function), encryptToken: expect.any(Function), refreshAccessToken: expect.any(Function), listCalendars: expect.any(Function) });
  });

  it("reads with business:read and changes with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.listCalendarConnections(call("/calendars"))).status).toBe(200);
    expect((await v1.listAccountCalendars(call(`/calendars/${connectionId}/calendars`), params())).status).toBe(200);
    expect(await (await connect()).json()).toMatchObject({ error: { code: "insufficient_scope" } });
    expect((await update({ staff_id: null })).status).toBe(403);
    expect((await remove()).status).toBe(403);
    expect(domain.createCalendarConnectLinkForApi).not.toHaveBeenCalled();
    expect(domain.updateCalendarConnectionForApi).not.toHaveBeenCalled();
    expect(domain.deleteCalendarConnectionForApi).not.toHaveBeenCalled();
  });
});

describe("widget keys", () => {
  const keyId = "7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e";
  const widgetKey = { id: keyId, label: "Site", status: "active", allowed_origins: ["https://example.com"], config: { position: "bottom-right", title: "" }, key: "wk_live_x", embed_snippet: '<script src="https://app.lobbystack.example/embed.js?key=wk_live_x" data-widget-key="wk_live_x" defer></script>', last_used_at: null, created_at: "2026-10-11T12:00:00.000Z" };
  const create = (body: unknown) => v1.createWidgetKey(call("/widget-keys", { method: "POST", body: JSON.stringify(body) }));
  const update = (body: unknown, id = keyId) => v1.updateWidgetKey(call(`/widget-keys/${id}`, { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ widget_key_id: id }) });

  it("lists keys and creates one with the script tag served from the dashboard", async () => {
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.example/dashboard");
    try {
      domain.listWidgetKeysForApi.mockResolvedValue([widgetKey]);
      expect(await (await v1.listWidgetKeys(call("/widget-keys"))).json()).toEqual({ data: [widgetKey], next_cursor: null, has_more: false });
      expect(domain.listWidgetKeysForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { appOrigin: "https://app.lobbystack.example" });
      // Website chat is a restricted capability, so issuing keys needs the deployment to turn it on.
      const response403 = await create({ allowed_origins: [] });
      expect(response403.status).toBe(403);
      vi.stubEnv("WIDGET_KEY_ISSUANCE_ENABLED", "true");
      domain.createWidgetKeyForApi.mockResolvedValue(widgetKey);
      const response = await create({ label: "Site", allowed_origins: ["https://example.com/contact"], config: { color: "#0f766e", lead_form: { enabled: true, require_email: true } } });
      expect(response.status).toBe(201);
      expect(domain.createWidgetKeyForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { label: "Site", allowed_origins: ["https://example.com/contact"], config: { color: "#0f766e", lead_form: { enabled: true, require_email: true } } }, { appOrigin: "https://app.lobbystack.example" });
      for (const bad of [{ allowed_origins: ["javascript:alert(1)"] }, { allowed_origins: ["example.com"] }, { allowed_origins: [], config: { color: "teal" } }, { allowed_origins: [], config: { localeOverride: "fr" } }, {}]) {
        expect((await create(bad)).status, JSON.stringify(bad)).toBe(400);
      }
    } finally {
      vi.unstubAllEnvs();
    }
    expect(domain.createWidgetKeyForApi).toHaveBeenCalledTimes(1);
  });

  it("checks a key's changes before the domain sees them", async () => {
    // Without APP_BASE_URL, the script tag is served from the origin the request came to.
    vi.stubEnv("APP_BASE_URL", "");
    try {
      domain.updateWidgetKeyForApi.mockResolvedValue({ ...widgetKey, status: "disabled" });
      expect((await update({ status: "disabled", label: null })).status).toBe(200);
      expect(domain.updateWidgetKeyForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), keyId, { status: "disabled", label: null }, { appOrigin: "https://app.example.com" });
      for (const bad of [{ status: "deleted" }, { label: "" }, { allowed_origins: ["ftp://example.com"] }, { config: { position: "top" } }]) {
        expect((await update(bad)).status, JSON.stringify(bad)).toBe(400);
      }
      expect((await update({ status: "active" }, "x")).status).toBe(400);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(domain.updateWidgetKeyForApi).toHaveBeenCalledTimes(1);
  });

  it("lists with business:read and changes with business:write", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.listWidgetKeys(call("/widget-keys"))).status).toBe(200);
    expect((await create({ allowed_origins: [] })).status).toBe(403);
    expect((await update({ status: "disabled" })).status).toBe(403);
    expect(domain.createWidgetKeyForApi).not.toHaveBeenCalled();
  });
});

describe("rules", () => {
  const ruleId = "3f0f6f2e-7c1a-4b8e-9a5d-2c3b4a5d6e7f";
  const otherId = "06d9c0dc-f18a-4cc6-a987-ac4963c87113";
  const rule = { id: ruleId, title: "No prices", content: "Never quote prices.", active: true, created_at: "2026-10-11T12:00:00.000Z", updated_at: "2026-10-11T12:00:00.000Z" };
  const params = (id = ruleId) => ({ params: Promise.resolve({ rule_id: id }) });

  it("lists the rules and adds one with checked fields", async () => {
    domain.listRulesForApi.mockResolvedValue([rule]);
    expect(await (await v1.listRules(call("/rules"))).json()).toEqual({ data: [rule], next_cursor: null, has_more: false });
    domain.createRuleForApi.mockResolvedValue(rule);
    const created = await v1.createRule(call("/rules", { method: "POST", body: JSON.stringify({ title: " No prices ", content: "Never quote prices." }) }));
    expect(created.status).toBe(201);
    expect(domain.createRuleForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { title: "No prices", content: "Never quote prices." });
    for (const bad of [{ title: "No prices" }, { title: "", content: "x" }, { title: "x".repeat(161), content: "x" }, { title: "x", content: "x".repeat(10_001) }, { title: "x", content: "x", order: 1 }]) {
      expect((await v1.createRule(call("/rules", { method: "POST", body: JSON.stringify(bad) }))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.createRuleForApi).toHaveBeenCalledTimes(1);
  });

  it("changes, deletes and reorders rules by id", async () => {
    domain.updateRuleForApi.mockResolvedValue({ ...rule, active: false });
    expect((await v1.updateRule(call(`/rules/${ruleId}`, { method: "PATCH", body: JSON.stringify({ active: false }) }), params())).status).toBe(200);
    expect(domain.updateRuleForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), ruleId, { active: false });
    expect(await (await v1.deleteRule(call(`/rules/${ruleId}`, { method: "DELETE" }), params())).json()).toEqual({ data: { id: ruleId, deleted: true } });
    domain.reorderRulesForApi.mockResolvedValue([rule]);
    const reordered = await v1.reorderRules(call("/rules/reorder", { method: "POST", body: JSON.stringify({ rule_ids: [otherId, ruleId] }) }));
    expect(await reordered.json()).toEqual({ data: [rule], next_cursor: null, has_more: false });
    expect(domain.reorderRulesForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { rule_ids: [otherId, ruleId] });
    expect((await v1.reorderRules(call("/rules/reorder", { method: "POST", body: JSON.stringify({ rule_ids: [] }) }))).status).toBe(400);
    expect((await v1.reorderRules(call("/rules/reorder", { method: "POST", body: JSON.stringify({ rule_ids: ["x"] }) }))).status).toBe(400);
    expect((await v1.updateRule(call("/rules/x", { method: "PATCH", body: JSON.stringify({ active: true }) }), params("x"))).status).toBe(400);
    // A rule takes only title, content and active, and calls read at most 4,000 characters of it.
    expect((await v1.updateRule(call(`/rules/${ruleId}`, { method: "PATCH", body: JSON.stringify({ position: 2 }) }), params())).status).toBe(400);
    expect((await v1.updateRule(call(`/rules/${ruleId}`, { method: "PATCH", body: JSON.stringify({ content: "x".repeat(4_001) }) }), params())).status).toBe(400);
    expect(domain.updateRuleForApi).toHaveBeenCalledTimes(1);
    expect(domain.reorderRulesForApi).toHaveBeenCalledTimes(1);
  });

  it("needs business:read to read and business:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.createRule(call("/rules", { method: "POST", body: JSON.stringify({ title: "x", content: "x" }) }))).status).toBe(403);
    expect((await v1.reorderRules(call("/rules/reorder", { method: "POST", body: JSON.stringify({ rule_ids: [ruleId] }) }))).status).toBe(403);
    expect((await v1.updateRule(call(`/rules/${ruleId}`, { method: "PATCH", body: JSON.stringify({ active: false }) }), params())).status).toBe(403);
    expect((await v1.deleteRule(call(`/rules/${ruleId}`, { method: "DELETE" }), params())).status).toBe(403);
    expect(domain.updateRuleForApi).not.toHaveBeenCalled();
    expect(domain.deleteRuleForApi).not.toHaveBeenCalled();
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write"] });
    expect((await v1.listRules(call("/rules"))).status).toBe(403);
    expect(domain.createRuleForApi).not.toHaveBeenCalled();
    expect(domain.reorderRulesForApi).not.toHaveBeenCalled();
    expect(domain.listRulesForApi).not.toHaveBeenCalled();
  });
});

describe("receptionist settings", () => {
  const receptionist = { greeting: "Hi", tone: "warm", summary: "Maple", summary_source: "operator", booking_policy: "Book", voice_instructions: null, sms_instructions: null, chat_instructions: null, transfer_mode: "never", transfer_number: null, booking_mode: "instant", appointment_change_policy: { enabled: true, allow_cancel: true, allow_reschedule: true, verification_mode: "phone_match_and_facts" }, updated_at: "2026-10-11T12:00:00.000Z" };

  it("reads the settings", async () => {
    domain.getReceptionistForApi.mockResolvedValue(receptionist);
    const response = await v1.getReceptionist(call("/receptionist"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: receptionist });
  });

  it("reads and changes another receptionist's settings with receptionist_id, which must be an id", async () => {
    const id = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    domain.getReceptionistForApi.mockResolvedValue(receptionist);
    domain.updateReceptionistForApi.mockResolvedValue(receptionist);
    expect((await v1.getReceptionist(call(`/receptionist?receptionist_id=${id}`))).status).toBe(200);
    expect(domain.getReceptionistForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { receptionistId: id });
    expect((await v1.updateReceptionist(call(`/receptionist?receptionist_id=${id}`, { method: "PATCH", body: JSON.stringify({ greeting: "Hello." }) }))).status).toBe(200);
    expect(domain.updateReceptionistForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { greeting: "Hello." }, { receptionistId: id });
    expect((await v1.getReceptionist(call("/receptionist?receptionist_id=front-desk"))).status).toBe(400);
  });

  it("passes the checked fields through and refuses anything the dashboard would refuse", async () => {
    domain.updateReceptionistForApi.mockResolvedValue({ ...receptionist, greeting: "Hello." });
    const response = await v1.updateReceptionist(call("/receptionist", { method: "PATCH", body: JSON.stringify({ greeting: " Hello. ", booking_mode: "request", transfer_number: "+14165550134" }) }));
    expect(response.status).toBe(200);
    expect(domain.updateReceptionistForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { greeting: "Hello.", booking_mode: "request", transfer_number: "+14165550134" }, { receptionistId: undefined });
    for (const bad of [{ transfer_mode: "sometimes" }, { summary: "Mine.", regenerate_summary: true }, { greeting: "" }, { appointment_change_policy: { enabled: false } }, { locale: "fr" }]) {
      expect((await v1.updateReceptionist(call("/receptionist", { method: "PATCH", body: JSON.stringify(bad) }))).status).toBe(400);
    }
    expect(domain.updateReceptionistForApi).toHaveBeenCalledTimes(1);
  });

  it("needs business:read to read and business:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await v1.updateReceptionist(call("/receptionist", { method: "PATCH", body: JSON.stringify({ greeting: "Hello." }) }))).status).toBe(403);
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write"] });
    expect((await v1.getReceptionist(call("/receptionist"))).status).toBe(403);
    expect(domain.updateReceptionistForApi).not.toHaveBeenCalled();
    expect(domain.getReceptionistForApi).not.toHaveBeenCalled();
  });
});

describe("public profile page", () => {
  const profile = {
    slug: "maple-salon",
    url: "https://app.lobbystack.example/profile/maple-salon",
    published: true,
    published_at: "2026-10-16T20:00:00.000Z",
    category: "Hair salon",
    description: "Cuts and colour.",
    address: { line1: "12 King St W", line2: null, city: "Toronto", region: "ON", postal_code: "M5H 1A1", country_code: "CA" },
    public_email: "hello@maple.example",
    show_phone: true,
    show_hours: true,
    show_services: true,
    show_map: true,
    widget_key_id: null,
    updated_at: "2026-10-16T20:00:00.000Z",
  };
  const update = (body: unknown) => v1.updatePublicProfile(call("/public-profile", { method: "PATCH", body: JSON.stringify(body) }));

  it("reads the page with its address on the dashboard's domain", async () => {
    vi.stubEnv("APP_BASE_URL", "https://app.lobbystack.example/dashboard");
    try {
      domain.getPublicProfileForApi.mockResolvedValue(profile);
      const response = await v1.getPublicProfile(call("/public-profile"));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: profile });
      expect(domain.getPublicProfileForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { appOrigin: "https://app.lobbystack.example" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("tidies text as the dashboard does and refuses what it would refuse", async () => {
    domain.updatePublicProfileForApi.mockResolvedValue(profile);
    const response = await update({ published: true, category: "  Hair   salon ", address: { city: " Toronto ", country_code: "ca", line2: "" }, public_email: null });
    expect(response.status).toBe(200);
    expect(domain.updatePublicProfileForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { published: true, category: "Hair salon", address: { city: "Toronto", country_code: "CA", line2: null }, public_email: null }, { appOrigin: "https://app.example.com" });
    for (const bad of [{ category: "a".repeat(81) }, { description: "a".repeat(751) }, { public_email: "not an email" }, { category: "Hair\u202esalon" }, { address: { country_code: "CAN" } }, { address: { postalCode: "M5H" } }, { widget_key_id: "not-a-uuid" }, { slug: "someone-else" }, { show_map: "yes" }]) {
      expect((await update(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(domain.updatePublicProfileForApi).toHaveBeenCalledTimes(1);
  });

  it("needs business:read to read and business:write to change", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:read"] });
    expect((await update({ published: false })).status).toBe(403);
    domain.resolveApiKey.mockResolvedValue({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", apiKeyId: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", scopes: ["business:write"] });
    expect((await v1.getPublicProfile(call("/public-profile"))).status).toBe(403);
    expect(domain.updatePublicProfileForApi).not.toHaveBeenCalled();
    expect(domain.getPublicProfileForApi).not.toHaveBeenCalled();
  });
});

// docs/features/public-profile-and-qr.md#point-a-code-at-another-website
describe("QR links", () => {
  const linkId = "7c1d2e3f-4a51-4b62-8c73-9d84e5f6a7b8";
  const link = { id: linkId, kind: "external", label: "Menu", external_url: "https://example.org/menu", receptionist_id: null, status: "active" };

  it("hands the domain the host names this deployment answers on, so an external link can't lead back to it", async () => {
    vi.stubEnv("APP_BASE_URL", "https://dashboard.example.net");
    vi.stubEnv("AUTH_TRUSTED_ORIGINS", "https://admin.example.net, https://www.example.net");
    try {
      domain.createQrLinkForApi.mockResolvedValue(link);
      domain.updateQrLinkForApi.mockResolvedValue(link);
      const body = { external_url: "https://example.org/menu", label: "Menu" };
      const created = await v1.createQrLink(call("/qr-links", { method: "POST", body: JSON.stringify(body) }));
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ data: link });
      const ownHosts = ["dashboard.example.net", "admin.example.net", "www.example.net", "app.example.com"];
      expect(domain.createQrLinkForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f" }), body, { appOrigin: "https://dashboard.example.net", ownHosts: expect.arrayContaining(ownHosts) });

      const updated = await v1.updateQrLink(call(`/qr-links/${linkId}`, { method: "PATCH", body: JSON.stringify({ external_url: "https://example.org/menu" }) }), { params: Promise.resolve({ qr_link_id: linkId }) });
      expect(updated.status).toBe(200);
      expect(domain.updateQrLinkForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), linkId, { external_url: "https://example.org/menu" }, { appOrigin: "https://dashboard.example.net", ownHosts: expect.arrayContaining(ownHosts) });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("PATCH /business", () => {
  it("passes the business type through with the other fields", async () => {
    domain.updateBusinessForApi.mockResolvedValue({});
    const response = await v1.updateBusiness(call("/business", { method: "PATCH", body: JSON.stringify({ business_type: " dental_clinic ", locale: "fr" }) }));
    expect(response.status).toBe(200);
    expect(domain.updateBusinessForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { business_type: "dental_clinic", locale: "fr" });
  });

  it("refuses an empty business type", async () => {
    const response = await v1.updateBusiness(call("/business", { method: "PATCH", body: JSON.stringify({ business_type: "  " }) }));
    expect(response.status).toBe(400);
    expect(domain.updateBusinessForApi).not.toHaveBeenCalled();
  });
});

describe("GET /me", () => {
  const me = { api_key: { id: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", name: "Zapier", prefix: "lsk_1a2b3c4d", scopes: ["knowledge:write"], created_at: "2026-09-27T12:00:00.000Z" }, business: { id: "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f", name: "Maple Salon" } };

  it("works for a key with a single unrelated scope", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId: me.business.id, apiKeyId: me.api_key.id, scopes: ["knowledge:write"] });
    domain.getMeForApi.mockResolvedValue(me);
    const response = await v1.getMe(call("/me"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: me });
  });

  it("returns 401 for a revoked key", async () => {
    domain.resolveApiKey.mockResolvedValue(null);
    const response = await v1.getMe(call("/me"));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(domain.getMeForApi).not.toHaveBeenCalled();
  });
});

describe("GET /appointments?contact_id", () => {
  it("passes a valid contact_id to the query with the other filters", async () => {
    domain.listAppointmentsForApi.mockResolvedValue({ data: [], next_cursor: null, has_more: false });
    const response = await v1.listAppointments(call("/appointments?contact_id=0cabb07b-ea18-4e9f-8f7b-356405838770&status=confirmed&starts_after=2026-09-01T00:00:00Z&limit=10"));
    expect(response.status).toBe(200);
    expect(domain.listAppointmentsForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ contactId: "0cabb07b-ea18-4e9f-8f7b-356405838770", status: "confirmed", limit: 10, startsAfter: new Date("2026-09-01T00:00:00Z") }));
  });

  it("rejects a malformed contact_id with 400", async () => {
    const response = await v1.listAppointments(call("/appointments?contact_id=abc"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request", message: "contact_id must be a UUID." } });
    expect(domain.listAppointmentsForApi).not.toHaveBeenCalled();
  });
});

describe("webhook event scopes", () => {
  const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
  const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
  const endpointId = "06d9c0dc-f18a-4cc6-a987-ac4963c87113";
  const endpoint = { id: endpointId, url: "https://hooks.example.com/a", description: null, events: ["call.completed"], status: "enabled", disabled_reason: null, created_at: "2026-09-27T12:00:00.000Z", updated_at: "2026-09-27T12:00:00.000Z" };
  const post = (events: string[]) => v1.createWebhook(call("/webhooks", { method: "POST", body: JSON.stringify({ url: "https://vendor.example.com/h", events }) }));
  const patch = (body: Record<string, unknown>) => v1.updateWebhook(call("/webhooks/x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ webhook_id: endpointId }) });

  it("rejects a webhooks:manage-only key subscribing to events it cannot read", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage"] });
    const response = await post(["call.completed", "message.taken"]);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("calls:read, messages:read") } });
    expect(domain.createWebhookEndpoint).not.toHaveBeenCalled();
  });

  it("creates the endpoint when the key has the read scope", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage", "calls:read"] });
    domain.createWebhookEndpoint.mockResolvedValue({ endpoint, secret: "whsec_x" });
    const response = await post(["call.completed"]);
    expect(response.status).toBe(201);
  });

  it("rejects moving an endpoint's url when the key cannot read its events", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage"] });
    domain.getWebhookEndpoint.mockResolvedValue(endpoint);
    const response = await patch({ url: "https://vendor.example.com/h" });
    expect(response.status).toBe(403);
    expect(domain.updateWebhookEndpoint).not.toHaveBeenCalled();
  });

  it("lets the key change only the description without the read scope", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage"] });
    domain.updateWebhookEndpoint.mockResolvedValue(endpoint);
    const response = await patch({ description: "Renamed" });
    expect(response.status).toBe(200);
    expect(domain.getWebhookEndpoint).not.toHaveBeenCalled();
  });

  it("ties the events about a survey response to surveys:read", async () => {
    const surveyEvents = ["survey_response.completed", "survey_response.cohort_assigned"];
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage", "calls:read"] });
    const refused = await post(["call.completed", ...surveyEvents]);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "insufficient_scope", message: "This API key needs surveys:read to subscribe to these events." } });
    expect(domain.createWebhookEndpoint).not.toHaveBeenCalled();

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage", "surveys:read"] });
    domain.createWebhookEndpoint.mockResolvedValue({ endpoint: { ...endpoint, events: surveyEvents }, secret: "whsec_x" });
    const response = await post(surveyEvents);
    expect(response.status).toBe(201);
    expect(domain.createWebhookEndpoint).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId, events: surveyEvents }));
  });

  it("ties the events that carry a text to texts:read", async () => {
    const textEvents = ["text.received", "text.sent"];
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage", "messages:read", "calls:read"] });
    const refused = await post(textEvents);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "insufficient_scope", message: "This API key needs texts:read to subscribe to these events." } });
    expect(domain.createWebhookEndpoint).not.toHaveBeenCalled();

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["webhooks:manage", "texts:read"] });
    domain.createWebhookEndpoint.mockResolvedValue({ endpoint: { ...endpoint, events: textEvents }, secret: "whsec_x" });
    const response = await post(textEvents);
    expect(response.status).toBe(201);
    expect(domain.createWebhookEndpoint).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId, events: textEvents }));
  });
});

describe("AI traces of text replies", () => {
  const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
  const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
  const traceId = "06d9c0dc-f18a-4cc6-a987-ac4963c87113";

  it("lists and reads text replies' traces only with texts:read as well as calls:read", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read"] });
    domain.getAiTraceForApi.mockResolvedValue({ id: traceId });
    expect((await v1.listAiTraces(call("/ai-traces"))).status).toBe(200);
    expect(domain.listAiTracesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ businessId }), expect.objectContaining({ includeTexts: false }));
    expect((await v1.getAiTrace(call(`/ai-traces/${traceId}`), { params: Promise.resolve({ trace_id: traceId }) })).status).toBe(200);
    expect(domain.getAiTraceForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ businessId }), traceId, { includeTexts: false });

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read", "texts:read"] });
    await v1.listAiTraces(call("/ai-traces"));
    expect(domain.listAiTracesForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ businessId }), expect.objectContaining({ includeTexts: true }));
    await v1.getAiTrace(call(`/ai-traces/${traceId}`), { params: Promise.resolve({ trace_id: traceId }) });
    expect(domain.getAiTraceForApi).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ businessId }), traceId, { includeTexts: true });

    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["texts:read"] });
    expect((await v1.listAiTraces(call("/ai-traces"))).status).toBe(403);
  });
});

describe("platform keys on v1 routes", () => {
  const businessId = "9e8d7c6b-5a49-4382-a716-1f2e3d4c5b6a";
  const ownerId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
  const { key, entry } = generatePlatformKey({ name: "AlloPlace CLI", partner: "alloplace", ownerEmail: "ops@alloplace.example", access: "all" });
  const platformCall = (path: string, init: RequestInit = {}) => new Request(`https://app.example.com/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, ...(init.headers ?? {}) } });

  beforeEach(() => { vi.stubEnv("PLATFORM_API_KEYS", JSON.stringify([entry])); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("answers GET /me without a business, showing the key's partner and access", async () => {
    const me = { api_key: { id: entry.id, name: "AlloPlace CLI", prefix: entry.prefix, scopes: [], created_at: entry.created_at }, business: null, platform: { partner: "alloplace", access: "all" } };
    domain.getPlatformMeForApi.mockResolvedValue(me);
    const response = await v1.getMe(platformCall("/me"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: me });
    expect(domain.getPlatformMeForApi).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "platform_key", platformKeyId: entry.id, partnerId: "alloplace", access: "all" }), null);
    expect(domain.resolveApiKey).not.toHaveBeenCalled();
    expect(domain.requirePlatformBusinessAccess).not.toHaveBeenCalled();
  });

  it("passes the header's business to GET /me", async () => {
    domain.getPlatformMeForApi.mockResolvedValue({});
    const response = await v1.getMe(platformCall("/me", { headers: { "LobbyStack-Business": businessId } }));
    expect(response.status).toBe(200);
    expect(domain.requirePlatformBusinessAccess).toHaveBeenCalledWith(expect.anything(), { businessId, partnerId: "alloplace", access: "all" });
    expect(domain.getPlatformMeForApi).toHaveBeenCalledWith(expect.anything(), expect.anything(), { businessId, platformKeyId: entry.id, partnerId: "alloplace", actingUserId: ownerId, actor: "platform_key" });
  });

  it("acts on the header's business on every other route", async () => {
    const response = await v1.listStaff(platformCall("/staff", { headers: { "LobbyStack-Business": businessId } }));
    expect(response.status).toBe(200);
    expect(domain.listStaffForApi).toHaveBeenCalledWith(expect.anything(), { businessId, platformKeyId: entry.id, partnerId: "alloplace", actingUserId: ownerId, actor: "platform_key" });
    const missing = await v1.listStaff(platformCall("/staff"));
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ error: { code: "business_required" } });
  });

  it("manages webhooks as the platform key, not as an api_keys row", async () => {
    const endpoint = { id: "06d9c0dc-f18a-4cc6-a987-ac4963c87113", url: "https://hooks.example.com/a", description: null, events: ["call.completed"], status: "enabled", disabled_reason: null, created_at: "2026-09-27T12:00:00.000Z", updated_at: "2026-09-27T12:00:00.000Z" };
    domain.createWebhookEndpoint.mockResolvedValue({ endpoint, secret: "whsec_x" });
    const response = await v1.createWebhook(platformCall("/webhooks", { method: "POST", headers: { "LobbyStack-Business": businessId }, body: JSON.stringify({ url: "https://vendor.example.com/h", events: ["call.completed"] }) }));
    expect(response.status).toBe(201);
    expect(domain.createWebhookEndpoint).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId, manager: { kind: "platform_key", platformKeyId: entry.id, partnerId: "alloplace", actingUserId: ownerId } }));
  });

  it("refuses a platform key that is not configured", async () => {
    vi.stubEnv("PLATFORM_API_KEYS", "");
    const response = await v1.getMe(platformCall("/me"));
    expect(response.status).toBe(401);
    expect(domain.getPlatformMeForApi).not.toHaveBeenCalled();
  });

  describe("POST /users", () => {
    const user = { id: "5b1c6f0e-2a4d-8b3c-9d1e-2f3a4b5c6d7e", email: "owner@acmeplumbing.ca", name: "Ana Owner", locale: "fr", email_verified: false, created_at: "2026-10-12T09:00:00.000Z" };
    const post = (body: unknown, headers: Record<string, string> = { "Idempotency-Key": "owner-acme" }) => v1.createUser(platformCall("/users", { method: "POST", headers, body: JSON.stringify(body) }));

    it("makes the account with the auth role and queues its setup email", async () => {
      domain.createUserForApi.mockResolvedValue({ user, replayed: false });
      const response = await post({ email: " owner@acmeplumbing.ca ", name: "Ana Owner", locale: "fr" });
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ data: user });
      expect(domain.createUserForApi).toHaveBeenCalledWith("auth", { key: expect.objectContaining({ kind: "platform_key", platformKeyId: entry.id }), idempotencyKey: "owner-acme", body: { email: "owner@acmeplumbing.ca", name: "Ana Owner", locale: "fr" }, beforeCreate: expect.any(Function) });
      expect(domain.enqueueAccountSetupEmail).toHaveBeenCalledWith("lobbystack_app", { user, appBaseUrl: expect.any(String) });
    });

    it("counts each new account against the key's limit of 20 an hour", async () => {
      // As the domain does: an account about to be made is counted first.
      domain.createUserForApi.mockImplementation(async (...args: unknown[]) => { await (args[1] as { beforeCreate?: () => Promise<void> }).beforeCreate?.(); return { user, replayed: false }; });
      expect((await post({ email: "owner@acmeplumbing.ca" })).status).toBe(201);
      expect(invites.limit).toHaveBeenCalledWith([["platform-user-create", "key-hour", entry.id, 20, 3_600, "rate_limit_key_hour"]]);
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_key_hour" });
      const limited = await post({ email: "kai@acmeplumbing.ca" }, { "Idempotency-Key": "owner-kai" });
      expect(limited.status).toBe(429);
      expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
      invites.limit.mockResolvedValueOnce({ allowed: false, status: 503, reason: "rate_limit_unavailable" });
      expect((await post({ email: "lee@acmeplumbing.ca" }, { "Idempotency-Key": "owner-lee" })).status).toBe(503);
      expect(domain.enqueueAccountSetupEmail).toHaveBeenCalledTimes(1);
    });

    it("marks a replay, and queues the email again only while the account is unverified", async () => {
      domain.createUserForApi.mockResolvedValue({ user: { ...user, email_verified: true }, replayed: true });
      const response = await post({ email: "owner@acmeplumbing.ca" });
      expect(response.status).toBe(201);
      expect(response.headers.get("idempotent-replayed")).toBe("true");
      expect(domain.enqueueAccountSetupEmail).not.toHaveBeenCalled();
    });

    it("refuses a request without an Idempotency-Key, an unknown field, or a per-business key", async () => {
      expect((await post({ email: "owner@acmeplumbing.ca" }, {})).status).toBe(400);
      expect((await post({ email: "owner@acmeplumbing.ca", password: "secret" })).status).toBe(400);
      const businessKey = await v1.createUser(call("/users", { method: "POST", headers: { "Idempotency-Key": "owner-acme" }, body: JSON.stringify({ email: "owner@acmeplumbing.ca" }) }));
      expect(businessKey.status).toBe(403);
      expect(domain.createUserForApi).not.toHaveBeenCalled();
    });
  });

  describe("POST /businesses", () => {
    const business = { id: "3f2a9c1e-5b7d-8e8a-9c21-7d4e5f6a8b90", name: "Acme Plumbing", timezone: "America/Toronto", locale: "en", website_url: null, business_type: "service_company", onboarding_stage: "website", booking_mode: "request", hours: [], created_at: "2026-10-11T21:00:00.000Z", updated_at: "2026-10-11T21:00:00.000Z" };
    const post = (body: unknown, headers: Record<string, string> = { "Idempotency-Key": "onboard-acme" }) => v1.createBusiness(platformCall("/businesses", { method: "POST", headers, body: JSON.stringify(body) }));

    it("creates the business as the key's owner, keyed by the Idempotency-Key", async () => {
      domain.createBusinessForApi.mockResolvedValue({ business, replayed: false });
      const response = await post({ name: " Acme Plumbing ", timezone: "America/Toronto" });
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ data: business });
      expect(response.headers.get("idempotent-replayed")).toBeNull();
      expect(domain.createBusinessForApi).toHaveBeenCalledWith(expect.anything(), {
        key: expect.objectContaining({ kind: "platform_key", platformKeyId: entry.id, partnerId: "alloplace" }),
        actingUserId: ownerId,
        idempotencyKey: "onboard-acme",
        requestHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        body: { name: "Acme Plumbing", timezone: "America/Toronto" },
      });
    });

    it("marks a replayed creation", async () => {
      domain.createBusinessForApi.mockResolvedValue({ business, replayed: true });
      const response = await post({ name: "Acme Plumbing", timezone: "America/Toronto" });
      expect(response.status).toBe(201);
      expect(response.headers.get("idempotent-replayed")).toBe("true");
    });

    it("hashes the same request the same way, whatever its key order or spacing", async () => {
      domain.createBusinessForApi.mockResolvedValue({ business, replayed: false });
      await post({ name: "Acme Plumbing", timezone: "America/Toronto", locale: "fr" });
      await post({ locale: "fr", timezone: "America/Toronto", name: "  Acme Plumbing" });
      const [first, second] = domain.createBusinessForApi.mock.calls.map(([, input]) => (input as { requestHash: string }).requestHash);
      expect(second).toBe(first);
    });

    it("validates the body before creating anything", async () => {
      const response = await post({ name: "Acme", timezone: "America/Toronto", owner: "someone" });
      expect(response.status).toBe(400);
      expect(domain.createBusinessForApi).not.toHaveBeenCalled();
    });

    it("refuses a request without an Idempotency-Key", async () => {
      const response = await post({ name: "Acme", timezone: "America/Toronto" }, {});
      expect(response.status).toBe(400);
      expect(domain.createBusinessForApi).not.toHaveBeenCalled();
    });

    it("refuses a per-business key", async () => {
      const response = await v1.createBusiness(call("/businesses", { method: "POST", headers: { "Idempotency-Key": "k" }, body: JSON.stringify({ name: "Acme", timezone: "UTC" }) }));
      expect(response.status).toBe(403);
      expect(domain.createBusinessForApi).not.toHaveBeenCalled();
    });
  });

  it("lists the businesses the key's partner onboarded, a page at a time", async () => {
    domain.listBusinessesForApi.mockResolvedValue({ data: [], next_cursor: null, has_more: false });
    const response = await v1.listBusinesses(platformCall("/businesses?limit=10&cursor=abc"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [], next_cursor: null, has_more: false });
    expect(domain.listBusinessesForApi).toHaveBeenCalledWith(expect.anything(), { partnerId: "alloplace", limit: 10, cursor: "abc" });
  });
});
