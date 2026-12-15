import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const domain = vi.hoisted(() => ({
  resolveApiKey: vi.fn(),
  touchApiKeyLastUsed: vi.fn(async () => undefined),
  listInfoPackagesForApi: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []),
  getInfoPackageForApi: vi.fn(),
  sendInfoPackageForApi: vi.fn(),
  listInfoPackageEmailsForApi: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ data: [], next_cursor: null, has_more: false })),
  getInfoPackageEmailForApi: vi.fn(),
}));

vi.mock("../domain-context", () => ({ createWorkerDomainContext: () => ({ db: {} }) }));
vi.mock("../error-reporting", () => ({ reportServerError: vi.fn() }));
// CI runs these tests with a real Redis, where every file's requests share one key's per-minute budget; the limiter has its own tests.
vi.mock("./rate-limit", async (importOriginal) => ({ ...(await importOriginal<typeof import("./rate-limit")>()), enforceApiRateLimit: vi.fn(async () => ({ allowed: true, limit: 120, remaining: 119, resetAt: Math.ceil(Date.now() / 60_000) * 60 })) }));
vi.mock("@lobbystack/domain", async () => {
  const packages = await import("../../../../../packages/domain/src/server/publicApi/packages");
  return {
    ...(await import("../../../../../packages/domain/src/server/publicApi/errors")),
    ...(await import("../../../../../packages/domain/src/server/publicApi/idempotency")),
    ...(await import("../../../../../packages/domain/src/server/publicApi/platformKeys")),
    bearerToken: (await import("../../../../../packages/domain/src/server/publicApi/apiKeys")).bearerToken,
    // The real readers, so a request's query is checked as a real request's is.
    readInfoPackagesApiQuery: packages.readInfoPackagesApiQuery,
    readInfoPackageEmailsApiFilter: packages.readInfoPackageEmailsApiFilter,
    ...domain,
  };
});

import { packageRoutes } from "./package-routes";

const businessId = "5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f";
const apiKeyId = "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6";
const packageId = "7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e";
const emailId = "9a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const caller = { businessId, apiKeyId };
const authorization = "Bearer lsk_12345678_abcdefghijklmnopqrstuvwxyzABCDEF";

const call = (path: string) => new Request(`https://app.example.com/api/v1${path}`, { headers: { authorization } });
const post = (path: string, body: unknown) => new Request(`https://app.example.com/api/v1${path}`, { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });
const at = <T extends string>(params: Record<T, string>) => ({ params: Promise.resolve(params) });

/** Every operation once, as a key would call it. */
const everyOperation = () => [
  packageRoutes.listPackages(call("/packages")),
  packageRoutes.getPackage(call(`/packages/${packageId}`), at({ package_id: packageId })),
  packageRoutes.sendPackage(post(`/packages/${packageId}/send`, { email: "sam@example.com" }), at({ package_id: packageId })),
  packageRoutes.listPackageEmails(call("/package-emails")),
  packageRoutes.getPackageEmail(call(`/package-emails/${emailId}`), at({ email_id: emailId })),
];
const reads = [domain.listInfoPackagesForApi, domain.getInfoPackageForApi, domain.sendInfoPackageForApi, domain.listInfoPackageEmailsForApi, domain.getInfoPackageEmailForApi];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("PACKAGES_ENABLED", "true");
  domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["packages:read", "packages:write"] });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("v1 info packages", () => {
  it("answers 404 at every address while PACKAGES_ENABLED is off, and reads nothing", async () => {
    vi.stubEnv("PACKAGES_ENABLED", "");
    for (const response of await Promise.all(everyOperation())) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "not_found", message: "Info packages are off on this deployment." } });
    }
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it("needs packages:read to read and packages:write to send", async () => {
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["calls:read", "contacts:read"] });
    const [list, get, send, emails, email] = await Promise.all(everyOperation());
    for (const response of [list!, get!, emails!, email!]) expect(await response.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("packages:read") } });
    expect(await send!.json()).toMatchObject({ error: { code: "insufficient_scope", message: expect.stringContaining("packages:write") } });
    domain.resolveApiKey.mockResolvedValue({ businessId, apiKeyId, scopes: ["packages:read"] });
    expect((await packageRoutes.sendPackage(post(`/packages/${packageId}/send`, { email: "sam@example.com" }), at({ package_id: packageId }))).status).toBe(403);
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it("lists the packages in one page, or the archived ones, and gives one by its id", async () => {
    domain.listInfoPackagesForApi.mockResolvedValue([{ id: packageId, name: "Move-in package" }]);
    const listed = await packageRoutes.listPackages(call("/packages?archived=true"));
    expect(await listed.json()).toEqual({ data: [{ id: packageId, name: "Move-in package" }], next_cursor: null, has_more: false });
    expect(domain.listInfoPackagesForApi).toHaveBeenCalledWith(expect.anything(), caller, { archived: true });
    expect((await packageRoutes.listPackages(call("/packages?archived=yes"))).status).toBe(400);

    domain.getInfoPackageForApi.mockResolvedValue({ id: packageId, revision: 4 });
    expect(await (await packageRoutes.getPackage(call(`/packages/${packageId}`), at({ package_id: packageId }))).json()).toEqual({ data: { id: packageId, revision: 4 } });
    const bad = await packageRoutes.getPackage(call("/packages/move-in"), at({ package_id: "move-in" }));
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "package_id must be a UUID.", details: [{ path: "package_id", message: "Must be a UUID." }] } });
  });

  it("lists the package emails with the page and the Sent log's filters, and gives one", async () => {
    domain.listInfoPackageEmailsForApi.mockResolvedValue({ data: [{ id: emailId }], next_cursor: "next", has_more: true });
    const response = await packageRoutes.listPackageEmails(call(`/package-emails?limit=10&cursor=abc&status=requested&package_id=${packageId.toUpperCase()}`));
    expect(await response.json()).toEqual({ data: [{ id: emailId }], next_cursor: "next", has_more: true });
    expect(domain.listInfoPackageEmailsForApi).toHaveBeenCalledWith(expect.anything(), caller, { limit: 10, cursor: "abc", filter: { packageId, status: "requested" } });

    const wrong = await packageRoutes.listPackageEmails(call("/package-emails?status=opened"));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: { code: "invalid_request", details: [{ path: "status" }] } });

    domain.getInfoPackageEmailForApi.mockResolvedValue({ id: emailId, status: "delivered" });
    expect(await (await packageRoutes.getPackageEmail(call(`/package-emails/${emailId}`), at({ email_id: emailId }))).json()).toEqual({ data: { id: emailId, status: "delivered" } });
    expect(domain.getInfoPackageEmailForApi).toHaveBeenCalledWith(expect.anything(), caller, emailId);
  });

  it("sends a package with the body checked, and answers 202 with the queued email", async () => {
    domain.sendInfoPackageForApi.mockResolvedValue({ id: emailId, status: "queued" });
    const body = { email: "sam@example.com", first_name: "Sam", call_id: emailId };
    const response = await packageRoutes.sendPackage(post(`/packages/${packageId}/send`, body), at({ package_id: packageId }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ data: { id: emailId, status: "queued" } });
    expect(domain.sendInfoPackageForApi).toHaveBeenCalledWith(expect.anything(), caller, packageId, body);

    // A field the contract doesn't have, or no address, is refused before anything is sent.
    for (const wrong of [{ email: "sam@example.com", channel: "call" }, { first_name: "Sam" }]) {
      const refused = await packageRoutes.sendPackage(post(`/packages/${packageId}/send`, wrong), at({ package_id: packageId }));
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(domain.sendInfoPackageForApi).toHaveBeenCalledTimes(1);
  });
});
