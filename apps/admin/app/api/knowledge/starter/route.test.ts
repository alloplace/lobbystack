import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What each request changes is the domain's (starterKnowledge.integration.test.ts);
// this checks what the routes hand over, and that they stay shut while the switch is off.
const mocks = vi.hoisted(() => ({ requireOperatorBusiness: vi.fn(), enabled: vi.fn(), get: vi.fn(), apply: vi.fn(), remove: vi.fn(), review: vi.fn() }));
vi.mock("@/lib/api-helpers", async (original) => ({ ...await original<typeof import("@/lib/api-helpers")>(), requireOperatorBusiness: mocks.requireOperatorBusiness }));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ db: "app-db" }) }));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  isStarterKnowledgeEnabled: mocks.enabled,
  getStarterKnowledge: mocks.get,
  applyStarterKnowledge: mocks.apply,
  removeStarterKnowledge: mocks.remove,
  markStarterKnowledgeReviewed: mocks.review,
}));

import { DELETE, GET, POST } from "./route";
import { POST as REVIEW } from "./review/route";

const url = "https://app.example.test/api/knowledge/starter?businessId=business-1";
const request = (method: string, body?: unknown) => new Request(url, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const view = { industry: "strata_management", load: null };
const who = { userId: "user-1", businessId: "business-1" };

beforeEach(() => {
  mocks.enabled.mockReturnValue(true);
  mocks.requireOperatorBusiness.mockResolvedValue({ session: { user: { id: "user-1" } }, businessId: "business-1" });
  for (const mock of [mocks.get, mocks.apply, mocks.review]) mock.mockResolvedValue(view);
  mocks.remove.mockResolvedValue({ deleted: 3, ownerKept: ["How can I reach you?"] });
});
afterEach(() => { vi.resetAllMocks(); });

describe("the Knowledge page's starter knowledge routes", () => {
  it("reads the business's starter knowledge", async () => {
    const response = await GET(request("GET"));
    expect(await response.json()).toEqual(view);
    expect(mocks.get).toHaveBeenCalledWith({ db: "app-db" }, who);
  });

  it("adds or changes an industry's starter knowledge from the Knowledge page", async () => {
    const response = await POST(request("POST", { industry: "other" }));
    expect(response.status).toBe(202);
    expect(mocks.apply).toHaveBeenCalledWith({ db: "app-db" }, { ...who, industry: "other", origin: "knowledge_page" });
    expect((await POST(request("POST", { industry: "" }))).status).toBe(400);
    expect(mocks.apply).toHaveBeenCalledTimes(1);
  });

  it("removes it and says what stays the owner's, and records a review", async () => {
    expect(await (await DELETE(request("DELETE"))).json()).toEqual({ deleted: 3, ownerKept: ["How can I reach you?"] });
    expect(mocks.remove).toHaveBeenCalledWith({ db: "app-db" }, who);
    expect(await (await REVIEW(request("POST"))).json()).toEqual(view);
    expect(mocks.review).toHaveBeenCalledWith({ db: "app-db" }, who);
  });

  it("passes on the domain's refusals", async () => {
    mocks.apply.mockRejectedValue(Object.assign(new Error("There's no starter knowledge for that industry."), { status: 400, code: "unknown_industry" }));
    const response = await POST(request("POST", { industry: "no_such_industry" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "unknown_industry" });
  });

  it("answers 404 to every request while industry starter knowledge is switched off", async () => {
    mocks.enabled.mockReturnValue(false);
    for (const response of [await GET(request("GET")), await POST(request("POST", { industry: "other" })), await DELETE(request("DELETE")), await REVIEW(request("POST"))]) expect(response.status).toBe(404);
    for (const mock of [mocks.get, mocks.apply, mocks.remove, mocks.review]) expect(mock).not.toHaveBeenCalled();
  });
});
