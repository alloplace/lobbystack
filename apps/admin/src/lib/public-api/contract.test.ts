import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { isAllowedUploadContentType } from "@lobbystack/contracts";
import { apiKeyScopes, apiOperations, apiScopesInUse, buildOpenApiDocument, businessApiKeyScopes, knowledgeUploadContentTypes, oauthGrantableScopes, offeredApiKeyScopes, platformOnlyScopes, webhookEventTypes, type ApiOperation } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

const adminRoot = fileURLToPath(new URL("../../../", import.meta.url));
const repositoryRoot = fileURLToPath(new URL("../../../../../", import.meta.url));

describe("v1 contract", () => {
  it("binds every documented operation to its route file and method", () => {
    for (const [operationId, operation] of Object.entries(apiOperations)) {
      const directory = operation.path.replace(/\{([a-z_]+)\}/g, "[$1]");
      const file = `${adminRoot}app/api/v1${directory}/route.ts`;
      expect(existsSync(file), `${operationId}: ${file}`).toBe(true);
      expect(readFileSync(file, "utf8")).toContain(`export const ${operation.method} = v1.${operationId};`);
    }
  });

  it("serves and documents each alias path as its operation", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { paths: Record<string, Record<string, { operationId: string; summary: string }>> };
    for (const [operationId, operation] of Object.entries(apiOperations) as Array<[string, ApiOperation]>) {
      for (const alias of operation.aliases ?? []) {
        const file = `${adminRoot}app/api/v1${alias.replace(/\{([a-z_]+)\}/g, "[$1]")}/route.ts`;
        expect(readFileSync(file, "utf8"), alias).toContain(`export const ${operation.method} = v1.${operationId};`);
        expect(document.paths[alias]?.[operation.method.toLowerCase()], alias).toMatchObject({ operationId: `${operationId}Alias`, summary: `${operation.summary} (alias)` });
      }
    }
    // Clients written before the Stripe plan's step 6 post links here.
    expect(apiOperations.linkBillingCatalog).toMatchObject({ path: "/billing/catalog/links", aliases: ["/billing/catalog/polar-links"] });
  });

  it("requires a declared scope on every operation except the key check", () => {
    for (const [operationId, operation] of Object.entries(apiOperations)) {
      if (operationId === "getMe") expect(operation.scope).toBeNull();
      else expect(apiKeyScopes).toContain(operation.scope);
    }
  });

  it("generates an OpenAPI 3.1 document with paths, scopes and webhooks", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { openapi: string; paths: Record<string, Record<string, { "x-required-scope": string }>>; webhooks: Record<string, unknown>; components: { schemas: Record<string, unknown> } };
    expect(document.openapi).toBe("3.1.0");
    expect(document.paths["/appointments"]?.post?.["x-required-scope"]).toBe("appointments:write");
    expect(Object.keys(document.webhooks).sort()).toEqual([...webhookEventTypes, "webhook.test"].sort());
    expect(document.components.schemas.Appointment).toBeDefined();
    expect(JSON.stringify(document)).not.toContain("\"pattern\":\"^([0-9a-fA-F]{8}");
  });

  it("resolves every reference from the document's root, as strict OpenAPI tools do", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { components: { schemas: Record<string, Record<string, unknown>> } };
    const references = new Set<string>();
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(collect);
      if (!value || typeof value !== "object") return;
      for (const [key, entry] of Object.entries(value)) {
        if (key === "$ref" && typeof entry === "string") references.add(entry);
        else collect(entry);
      }
    };
    collect(document);
    // A local reference is a JSON pointer from the root of the whole document, not of the schema it sits in.
    const resolve = (reference: string): unknown => reference.slice(2).split("/").map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"))
      .reduce<unknown>((target, segment) => (target && typeof target === "object" ? (target as Record<string, unknown>)[segment] : undefined), document);
    expect(references.size).toBeGreaterThan(0);
    expect([...references].filter((reference) => !reference.startsWith("#/") || resolve(reference) === undefined)).toEqual([]);
    // The plan wording, which zod defines once per schema that uses it, is a component of its own.
    expect(document.components.schemas.BillingCatalogApply).not.toHaveProperty("$defs");
    expect(document.components.schemas.PlanDisplayText).toMatchObject({ type: "object", required: ["en", "fr", "es", "sr"] });
  });

  it("documents the LobbyStack-Business header on every operation that acts on a business", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { paths: Record<string, Record<string, { parameters?: Array<{ name: string; in: string; required?: boolean; description: string }> }>> };
    for (const operation of Object.values(apiOperations) as ApiOperation[]) {
      const header = document.paths[operation.path]?.[operation.method.toLowerCase()]?.parameters?.find((parameter) => parameter.name === "LobbyStack-Business");
      if (operation.business === "none") {
        expect(header, `${operation.method} ${operation.path}`).toBeUndefined();
        continue;
      }
      expect(header, `${operation.method} ${operation.path}`).toMatchObject({ in: "header" });
      expect(header?.required).toBeUndefined();
      expect(header?.description).toContain(operation.business === "optional" ? "Optional here" : "Required with a platform key");
    }
  });

  it("puts platform-only scopes only on platform operations, which act on no one business", () => {
    for (const [operationId, operation] of Object.entries(apiOperations) as Array<[string, ApiOperation]>) {
      if (operation.scope && platformOnlyScopes.includes(operation.scope as never)) expect(operation.business, operationId).toBe("none");
      if (operation.business === "none") expect(operation.tag, operationId).toBe("Platform");
    }
  });

  it("accepts for API uploads only file types the storage layer accepts for knowledge", () => {
    for (const contentType of knowledgeUploadContentTypes) expect(isAllowedUploadContentType("knowledge", contentType), contentType).toBe(true);
  });

  it("publishes the business type and onboarding stage on the Business object", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { components: { schemas: Record<string, { required?: string[]; properties: Record<string, unknown> }> } };
    expect(document.components.schemas.Business?.required).toEqual(expect.arrayContaining(["business_type", "onboarding_stage"]));
    expect(document.components.schemas.BusinessUpdate?.properties).toHaveProperty("business_type");
  });

  it("requires an Idempotency-Key on POST /businesses and documents it", () => {
    expect(apiOperations.createBusiness).toMatchObject({ idempotent: "required", business: "none", scope: "businesses:create" });
    const document = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" }) as { paths: Record<string, Record<string, { parameters?: Array<{ name: string; required?: boolean }> }>> };
    expect(document.paths["/businesses"]?.post?.parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", required: true }));
  });

  it("keeps platform-only scopes off per-business keys, OAuth grants and Settings", () => {
    expect([...platformOnlyScopes]).toEqual(["businesses:create", "users:create"]);
    for (const scope of platformOnlyScopes) {
      expect(apiKeyScopes).toContain(scope);
      expect(businessApiKeyScopes).not.toContain(scope);
      expect(oauthGrantableScopes).not.toContain(scope);
    }
    // MCP has no tools for the onboarding scopes; list_questions brought knowledge:read.
    expect([...oauthGrantableScopes]).toEqual(["business:read", "business:write", "calls:read", "contacts:read", "contacts:write", "appointments:read", "appointments:write", "messages:read", "knowledge:read", "knowledge:write"]);
  });

  it("offers in Settings only per-business scopes an endpoint uses, each with a label", () => {
    expect(offeredApiKeyScopes.every((scope) => apiScopesInUse.includes(scope) && businessApiKeyScopes.includes(scope))).toBe(true);
    for (const scope of apiScopesInUse) if (!platformOnlyScopes.includes(scope as never)) expect(offeredApiKeyScopes).toContain(scope);
    const settings = JSON.parse(readFileSync(`${adminRoot}public/locales/en/settings.json`, "utf8")) as { apiKeys: { scopes: Record<string, string> } };
    for (const scope of offeredApiKeyScopes) expect(settings.apiKeys.scopes[scope.replace(":", "_")], scope).toEqual(expect.any(String));
  });

  it("labels every webhook event the dashboard offers an endpoint", () => {
    const settings = JSON.parse(readFileSync(`${adminRoot}public/locales/en/settings.json`, "utf8")) as { webhooks: { events: Record<string, string> } };
    // The dashboard looks an event's label up by its type with the dot as an underscore (live-webhooks-surface.tsx).
    for (const type of webhookEventTypes) expect(settings.webhooks.events[type.replace(".", "_")], type).toEqual(expect.any(String));
  });

  it("keeps the committed Mintlify OpenAPI file in sync with the schemas", () => {
    const committed = JSON.parse(readFileSync(`${repositoryRoot}mintlify/api-reference/openapi.json`, "utf8")) as unknown;
    const generated = buildOpenApiDocument({ serverUrl: "https://app.lobbystack.com/api/v1" });
    expect(committed, "Run pnpm api:openapi to regenerate mintlify/api-reference/openapi.json.").toEqual(JSON.parse(JSON.stringify(generated)));
  });

  // The scope table of mintlify/api/authentication.mdx and its French and Spanish copies.
  it("lists every operation under its scope in each language's scope table", () => {
    const expected = new Map<string, string[]>();
    for (const operation of Object.values(apiOperations) as ApiOperation[]) {
      if (operation.scope) expected.set(operation.scope, [...(expected.get(operation.scope) ?? []), `${operation.method} ${operation.path}`]);
    }
    for (const page of ["mintlify/api/authentication.mdx", "mintlify/fr/api/authentication.mdx", "mintlify/es/api/authentication.mdx"]) {
      const rows = new Map(readFileSync(`${repositoryRoot}${page}`, "utf8").split("\n").flatMap((line) => {
        const row = /^\| `([a-z_]+:[a-z]+)` \| (.+) \|$/.exec(line);
        return row ? [[row[1]!, [...row[2]!.matchAll(/`(GET|POST|PUT|PATCH|DELETE) (\/[^`]*)`/g)].map((match) => `${match[1]} ${match[2]}`).sort()] as const] : [];
      }));
      expect([...rows.keys()].sort(), page).toEqual([...expected.keys()].sort());
      for (const [scope, operations] of expected) expect(rows.get(scope), `${page}: ${scope}`).toEqual([...operations].sort());
    }
  });

  it("titles the document with the deployment's name and names no product in its descriptions", () => {
    const document = buildOpenApiDocument({ serverUrl: "https://demo.alloplace.com/api/v1", appName: "AlloPlace" }) as { info: { title: string } };
    expect(document.info.title).toBe("AlloPlace API");
    // The header is a wire name clients send, so it keeps its name.
    expect(JSON.stringify(document).replaceAll("LobbyStack-Business", "")).not.toContain("LobbyStack");
  });
});
