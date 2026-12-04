import { beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  requireOperatorBusiness: async () => ({ session: { user: { id: "user_1" } }, businessId: "business_1" }),
}));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ db: "app" }) }));
vi.mock("@lobbystack/domain", () => ({ listContacts: list }));

import { GET } from "./route";

beforeEach(() => { vi.clearAllMocks(); list.mockResolvedValue({ contacts: [], pagination: { total: 0 } }); });

describe("listing contacts", () => {
  it("lists only blocked contacts when asked", async () => {
    const response = await GET(new Request("http://localhost:3000/api/contacts?limit=10&offset=20&search=&blocked=true"));
    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith({ db: "app" }, { userId: "user_1", businessId: "business_1", blocked: true, limit: 10, offset: 20 });
  });

  it("lists everyone otherwise", async () => {
    await GET(new Request("http://localhost:3000/api/contacts?limit=10&offset=0&search=ada&blocked=false"));
    expect(list).toHaveBeenCalledWith({ db: "app" }, { userId: "user_1", businessId: "business_1", search: "ada", limit: 10, offset: 0 });
  });
});
