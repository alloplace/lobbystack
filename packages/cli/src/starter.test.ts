import { describe, expect, it } from "vitest";

import { exitCodes } from "./errors";
import { BUSINESS, fakeApi, runCli } from "./testing";

const strata = { key: "strata_management", name: "Strata property management", names: { en: "Strata property management", fr: "Gestion de copropriétés (strata)", es: "Administración de condominios (strata)", sr: "Upravljanje stambenim zajednicama (strata)" }, group: "property", version: 2, languages: ["en", "fr"] };
const load = {
  id: "6a1f2b3c-4d5e-4f60-8a71-9b82c3d4e5f6",
  industry: "strata_management",
  version: 1,
  latest_version: 2,
  language: "en",
  status: "loaded",
  origin: "onboarding",
  error: null,
  failed: [],
  skipped: [{ key: "service:move-booking", reason: "service_exists" }],
  owner_kept: [],
  items: [
    { key: "faq:contact", kind: "entry", id: "7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d0e", title: "How can I reach Harbour Strata?", changed: false },
    { key: "faq:pay-fees", kind: "entry", id: "0b7c1d2e-3f40-4a51-8b62-7c83d94ea5b6", title: "Paying strata fees", changed: true },
  ],
  reviewed_at: null,
  loaded_at: "2026-12-01T08:01:00.000Z",
  created_at: "2026-12-01T08:00:00.000Z",
};
const starter = (value: typeof load | Record<string, unknown> | null) => ({ body: { data: { industry: "strata_management", load: value } } });

describe("lobbystack starter", () => {
  it("lists the industries, and shows the business's starter knowledge item by item", async () => {
    const api = fakeApi({ "GET /api/v1/starter-knowledge/industries": { body: { data: [strata], next_cursor: null, has_more: false } }, "GET /api/v1/starter-knowledge": starter(load) });
    const industries = await runCli(["starter", "industries"], { fetch: api.fetch });
    expect(industries.code).toBe(exitCodes.ok);
    expect(industries.out).toMatch(/^KEY\s+NAME\s+GROUP\s+VERSION\s+LANGUAGES\nstrata_management\s+Strata property management\s+property\s+2\s+en, fr$/);

    const status = await runCli(["starter", "status"], { fetch: api.fetch });
    expect(status.code).toBe(exitCodes.ok);
    expect(status.out).toContain("Version:    1, and version 2 is out");
    expect(status.out).toContain("Status:     in place");
    expect(status.out).toContain("Left out, as the business already has one like it:\nITEM                  REASON\nservice:move-booking  service_exists");
    expect(status.out).toMatch(/entry\s+Paying strata fees\s+true/);
    expect(api.sent.at(-1)?.headers["LobbyStack-Business"]).toBe(BUSINESS);

    const none = fakeApi({ "GET /api/v1/starter-knowledge": starter(null) });
    expect((await runCli(["starter", "status"], { fetch: none.fetch })).out).toBe("The industry is strata_management, without starter knowledge. Add it with lobbystack starter apply strata_management.");
  });

  it("adds an industry's, follows the worker with --wait, and exits 1 when some of it couldn't be added", async () => {
    const queued = { ...load, status: "queued", origin: "api", items: [] };
    const api = fakeApi({ "POST /api/v1/starter-knowledge": { status: 202, ...starter(queued) }, "GET /api/v1/starter-knowledge": [starter({ ...queued, status: "loading" }), starter(load)] });
    const applied = await runCli(["starter", "apply", "strata_management", "--wait"], { fetch: api.fetch });
    expect(applied.code).toBe(exitCodes.ok);
    expect(api.sent.map((request) => `${request.method} ${request.path}`)).toEqual(["POST /api/v1/starter-knowledge", "GET /api/v1/starter-knowledge", "GET /api/v1/starter-knowledge"]);
    expect(api.sent[0]!.body).toEqual({ industry: "strata_management" });
    expect(applied.out).toContain("Status:     in place");

    const partial = fakeApi({ "POST /api/v1/starter-knowledge": { status: 202, ...starter(queued) }, "GET /api/v1/starter-knowledge": starter({ ...load, status: "partial", failed: [{ key: "file:guides/01-what-the-strata-team-helps-with.md", reason: "knowledge_storage_full" }] }) });
    const stopped = await runCli(["starter", "apply", "strata_management", "--wait"], { fetch: partial.fetch });
    expect(stopped.code).toBe(exitCodes.failed);
    expect(stopped.err).toContain("Some items couldn't be added: file:guides/01-what-the-strata-team-helps-with.md (knowledge_storage_full). Run the same command again to try them again.");

    // A failed load stopped partway: what it added stays.
    const failed = fakeApi({ "POST /api/v1/starter-knowledge": { status: 202, ...starter(queued) }, "GET /api/v1/starter-knowledge": starter({ ...load, status: "failed", error: "The worker gave up after repeated errors." }) });
    const gaveUp = await runCli(["starter", "apply", "strata_management", "--wait"], { fetch: failed.fetch });
    expect(gaveUp.code).toBe(exitCodes.failed);
    expect(gaveUp.err).toContain("Adding it stopped before the end. The worker gave up after repeated errors. What was added stays: run the same command again to add the rest.");

    // Without --wait it answers at once, with the load queued.
    const quick = fakeApi({ "POST /api/v1/starter-knowledge": { status: 202, ...starter(queued) } });
    expect((await runCli(["starter", "apply", "strata_management"], { fetch: quick.fetch })).out).toContain("Status:     queued: the worker adds it within a minute or two");
  });

  it("removes it, and names what stays because someone changed it", async () => {
    const api = fakeApi({ "DELETE /api/v1/starter-knowledge": { body: { data: { deleted: 21, owner_kept: ["Paying strata fees"] } } } });
    const removed = await runCli(["starter", "remove"], { fetch: api.fetch });
    expect(removed.out).toBe("Deleted 21 starter items nobody had changed. These stay as the business's own, since someone changed them: Paying strata fees.");
  });

  it("plans and runs an operator's upgrade, without the business header", async () => {
    const planned = { business_id: BUSINESS, name: "Harbour Strata", from_version: 1, from_language: "en", to_language: "en", status: "would_queue", reason: null, available_at: null, changes: { add: 1, update: 3, remove: 0, unchanged: 20, owner_keeps: 1 }, owner_kept: ["Paying strata fees"] };
    const result = { industry: "strata_management", version: 2, dry_run: true, businesses: [planned], has_more: false };
    const api = fakeApi({ "POST /api/v1/starter-knowledge/upgrades": [{ body: { data: result } }, { status: 202, body: { data: { ...result, dry_run: false, businesses: [{ ...planned, status: "queued", available_at: "2026-12-01T09:00:00.000Z" }], has_more: true } } }] });
    const plan = await runCli(["starter", "upgrade", "--industry", "strata_management", "--plan"], { fetch: api.fetch });
    expect(plan.code).toBe(exitCodes.ok);
    expect(api.sent[0]).toMatchObject({ method: "POST", path: "/api/v1/starter-knowledge/upgrades", body: { industry: "strata_management", dry_run: true } });
    // The run acts on no one business.
    expect(api.sent[0]!.headers["LobbyStack-Business"]).toBeUndefined();
    expect(plan.out).toMatch(/Harbour Strata\s+1 en\s+2 en\s+would_queue\s+1 added, 3 rewritten, 0 deleted, 1 kept/);
    expect(plan.out).toContain("Left as someone changed them:\n- Harbour Strata: Paying strata fees");
    expect(plan.out).toContain("Nothing was changed. Without --plan, 1 of these would be queued.");

    const run = await runCli(["starter", "upgrade", "--industry", "strata_management", "--limit", "50", "--per-hour", "30"], { fetch: api.fetch });
    expect(run.code).toBe(exitCodes.ok);
    expect(api.sent[1]!.body).toEqual({ industry: "strata_management", dry_run: false, limit: 50, per_hour: 30 });
    expect(run.out).toContain("2026-12-01T09:00:00.000Z");
    expect(run.out).toContain("Queued 1. The worker starts them at the times shown. More businesses wait: run it again for the next ones.");

    for (const args of [["--plan"], ["--industry", "strata_management", "--limit", "0"], ["--industry", "strata_management", "--limit", "501"], ["--industry", "strata_management", "--per-hour", "2.5"], ["strata_management"]]) {
      expect((await runCli(["starter", "upgrade", ...args], { fetch: api.fetch })).code, args.join(" ")).toBe(exitCodes.invalid);
    }
    expect(api.sent).toHaveLength(2);
  });
});
