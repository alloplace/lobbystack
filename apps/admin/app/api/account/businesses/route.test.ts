import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ list: vi.fn(), session: vi.fn() }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  requireApiSession: fixture.session,
  getAppDatabase: () => ({ db: "app-db" }),
}));
vi.mock("@lobbystack/domain", () => ({
  ACCOUNT_BUSINESS_SEARCH_MAX: 100,
  accountBusinessFilters: ["all", "attention", "minutes", "setup", "live"],
  accountBusinessSorts: ["attention", "name", "calls", "minutes", "activity"],
  accountBusinessPageSizes: [25, 50, 100],
  listAccountBusinesses: fixture.list,
}));

import { GET } from "./route";

const get = (search = "") => GET(new Request(`http://localhost:3000/api/account/businesses${search}`));
const page = { totals: { businesses: 2 }, counts: { all: 2 }, activity: { pending: 0, countedAt: null }, items: [{ businessId: "business_1" }, { businessId: "business_2" }], page: { size: 50, from: 1, to: 2, matched: 2, nextCursor: null, previousCursor: null } };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.session.mockResolvedValue({ user: { id: "user_1" } });
  fixture.list.mockResolvedValue(page);
});

describe("GET /api/account/businesses", () => {
  it("lists the signed-in account's businesses, and tells browsers and proxies to keep no copy", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(fixture.list).toHaveBeenCalledWith("app-db", "user_1", {});
  });

  it("passes the search, filter, order, page size and cursor on", async () => {
    await get("?q=%20ch%C3%A2teau%20&filter=attention&sort=calls&limit=25&cursor=eyJzIjoiY2FsbHMifQ");
    expect(fixture.list).toHaveBeenCalledWith("app-db", "user_1", { q: "château", filter: "attention", sort: "calls", limit: 25, cursor: "eyJzIjoiY2FsbHMifQ" });
    // An emptied search box is no search, not a mistake.
    await get("?q=&filter=&cursor=");
    expect(fixture.list).toHaveBeenLastCalledWith("app-db", "user_1", {});
  });

  it("takes the account from the session, whatever the request names", async () => {
    await get("?userId=user_2&businessId=business_9&accountId=user_2");
    expect(fixture.list).toHaveBeenCalledWith("app-db", "user_1", {});
  });

  it("answers 400 with the parameter that is wrong, and reads nothing", async () => {
    for (const [search, field] of [["?filter=everything", "filter"], ["?sort=random", "sort"], ["?limit=500", "limit"], ["?limit=ten", "limit"], [`?q=${"x".repeat(101)}`, "q"], [`?cursor=${"x".repeat(1_025)}`, "cursor"]] as const) {
      const response = await get(search);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "invalid_request", details: [expect.objectContaining({ path: field })] });
    }
    expect(fixture.list).not.toHaveBeenCalled();
  });

  it("answers 401 to a request without a session", async () => {
    fixture.session.mockRejectedValue(Response.json({ error: "Authentication required.", code: "unauthorized" }, { status: 401 }));
    const response = await get();
    expect(response.status).toBe(401);
    expect(fixture.list).not.toHaveBeenCalled();
  });
});
