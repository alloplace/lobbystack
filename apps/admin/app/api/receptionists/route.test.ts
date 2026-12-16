import { NO_LISTING_DETAILS } from "@lobbystack/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asJson, receptionistAllowanceState, receptionistListItem, receptionistListPage, receptionistView } from "@/lib/receptionist-testing";

// What the route reads from the request and hands to the domain; the queries
// themselves are covered by receptionists.integration.test.ts. The mocks are
// typed, so the fixtures keep the domain's shapes.
type Domain = typeof import("@lobbystack/domain");
const fixture = vi.hoisted(() => ({
  denied: false,
  options: vi.fn(),
  list: vi.fn<Domain["listReceptionistsInTransaction"]>(),
  allowance: vi.fn<Domain["receptionistAllowanceInTransaction"]>(),
  businessPageAddress: vi.fn<Domain["businessPageAddressInTransaction"]>(),
  create: vi.fn<Domain["createReceptionistInTransaction"]>(),
}));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    if (fixture.denied) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return await callback({ session: { user: { id: "owner" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({
  ...await original<typeof import("@lobbystack/domain")>(),
  listReceptionistsInTransaction: fixture.list,
  receptionistAllowanceInTransaction: fixture.allowance,
  businessPageAddressInTransaction: fixture.businessPageAddress,
  createReceptionistInTransaction: fixture.create,
}));
import { GET, POST } from "./route";

const FRONT_DESK = "00000000-0000-4000-8000-0000000000a1";
const GASTOWN = "00000000-0000-4000-8000-0000000000b2";
const allowance = receptionistAllowanceState();
const businessPageAddress = { countryCode: "CA", published: true };
const page = receptionistListPage([receptionistListItem({ id: FRONT_DESK, name: "Front desk", isDefault: true }), receptionistListItem({ id: GASTOWN, name: "Gastown store", sortOrder: 1, phoneNumbers: 1 })]);
const list = (query = "") => GET(new Request(`http://localhost:3000/api/receptionists${query}`));
const add = (body: unknown) => POST(new Request("http://localhost:3000/api/receptionists", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.denied = false;
  fixture.list.mockResolvedValue(page);
  fixture.allowance.mockResolvedValue(allowance);
  fixture.businessPageAddress.mockResolvedValue(businessPageAddress);
  fixture.create.mockImplementation(async (_tx, input) => receptionistView({ id: GASTOWN, name: input.receptionist.name }));
});

describe("the Receptionists page's list", () => {
  it("gives the first page of current receptionists with the plan's allowance and the business page's address, to anyone on the team", async () => {
    const response = await list();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(asJson({ ...page, allowance, businessPageAddress }));
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", view: "current", status: undefined, search: undefined, page: 1, pageSize: 10 });
    expect(fixture.allowance).toHaveBeenCalledWith(tx, { businessId: "business" });
    expect(fixture.businessPageAddress).toHaveBeenCalledWith(tx, { businessId: "business" });
    expect(fixture.options).toHaveBeenCalledWith(undefined);
  });

  it("passes the archived view, a status, a trimmed search and the page asked for", async () => {
    await list("?view=archived&status=paused&search=%20%20gastown%20&page=3&pageSize=20");
    expect(fixture.list).toHaveBeenCalledWith(tx, { businessId: "business", view: "archived", status: "paused", search: "gastown", page: 3, pageSize: 20 });
  });

  it("reads anything else as the first page of 10 current receptionists, without a search", async () => {
    for (const query of ["?view=everything&page=0", "?page=two&pageSize=0", "?page=1.5&search=%20&pageSize=51", "?page=10001&pageSize=ten"]) {
      await list(query);
      expect(fixture.list).toHaveBeenLastCalledWith(tx, { businessId: "business", view: "current", status: undefined, search: undefined, page: 1, pageSize: 10 });
    }
  });

  it("refuses a status that isn't one, before reading anything", async () => {
    const response = await list("?status=archived");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "status must be active or paused.", code: "invalid_status" });
    expect(fixture.list).not.toHaveBeenCalled();
  });
});

describe("adding a receptionist", () => {
  it("adds it for an owner or admin, copying another's settings when asked", async () => {
    const response = await add({ name: "  Gastown store ", description: "Our store on Water Street", handle: "gastown", copyFromId: "00000000-0000-4000-8000-0000000000A1" });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ receptionist: asJson(receptionistView({ id: GASTOWN, name: "Gastown store" })) });
    expect(fixture.options).toHaveBeenCalledWith({ minimumRole: "business_admin" });
    expect(fixture.create).toHaveBeenCalledWith(tx, {
      businessId: "business",
      actorUserId: "owner",
      receptionist: { name: "Gastown store", description: "Our store on Water Street", handle: "gastown", copyFromId: "00000000-0000-4000-8000-0000000000a1" },
    });
  });

  it("adds it with its own location in the stored spelling, and reads an empty one as none", async () => {
    const location = { unitNumber: " 1504 ", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "bc", postalCode: "v6c0a1", countryCode: "ca", summary: null };
    expect((await add({ name: "Gastown store", location })).status).toBe(201);
    expect(fixture.create).toHaveBeenLastCalledWith(tx, {
      businessId: "business",
      actorUserId: "owner",
      receptionist: { name: "Gastown store", location: { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null, ...NO_LISTING_DETAILS } },
    });
    expect((await add({ name: "Gastown store", location: { city: " ", countryCode: "CA" } })).status).toBe(201);
    expect(fixture.create).toHaveBeenLastCalledWith(tx, { businessId: "business", actorUserId: "owner", receptionist: { name: "Gastown store", location: null } });
    // Without a country, the domain gives it the business page's or refuses it. A listing's details the form leaves blank are none, as the dialog saves a whole location.
    expect((await add({ name: "Gastown store", location: { city: "Vancouver" } })).status).toBe(201);
    expect(fixture.create).toHaveBeenLastCalledWith(tx, {
      businessId: "business",
      actorUserId: "owner",
      receptionist: { name: "Gastown store", location: { unitNumber: null, streetNumber: null, streetName: null, city: "Vancouver", stateOrProvince: null, postalCode: null, summary: null, ...NO_LISTING_DETAILS } },
    });
  });

  it("adds it with its own opening hours, sorted, and reads an empty week as the business's", async () => {
    const sunday = { dayOfWeek: 0, openMinutes: 720, closeMinutes: 960 };
    const saturday = { dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 };
    expect((await add({ name: "Gastown store", hours: [saturday, sunday] })).status).toBe(201);
    expect(fixture.create).toHaveBeenLastCalledWith(tx, { businessId: "business", actorUserId: "owner", receptionist: { name: "Gastown store", hours: [sunday, saturday] } });
    expect((await add({ name: "Gastown store", hours: [] })).status).toBe(201);
    expect(fixture.create).toHaveBeenLastCalledWith(tx, { businessId: "business", actorUserId: "owner", receptionist: { name: "Gastown store", hours: null } });
  });

  it.each([
    [{ name: "Gastown", location: "100 Sample Street" }, "invalid_location"],
    [{ name: "Gastown", location: { city: "Vancouver", countryCode: "Canada" } }, "invalid_location"],
    [{ name: "Gastown", location: { streetNumber: "100", countryCode: "CA" } }, "location_street_parts"],
    [{ name: "Gastown", location: { city: "Vancouver", stateOrProvince: "ON", postalCode: "V6C 0A1", countryCode: "US" } }, "location_region"],
    [{ name: "Gastown", hours: "weekends" }, "invalid_hours"],
    [{ name: "Gastown", hours: [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 540 }] }, "invalid_hours"],
  ])("refuses the location or hours of %j with %s before opening a transaction", async (body, code) => {
    const response = await add(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(fixture.options).not.toHaveBeenCalled();
  });

  it.each([null, [], {}, { name: "" }, { name: "Gastown", handle: "two words" }, { name: "Gastown", copyFromId: "front-desk" }, { name: "Gastown", listed: "yes" }])("refuses %j before opening a transaction", async (body) => {
    expect((await add(body)).status).toBe(400);
    expect(fixture.options).not.toHaveBeenCalled();
    expect(fixture.create).not.toHaveBeenCalled();
  });

  it("says why when the plan has no room left", async () => {
    const message = "Your plan includes 5 active receptionists. Pause one or upgrade to add another.";
    fixture.create.mockRejectedValue(Object.assign(new Error(message), { status: 409, code: "receptionist_limit" }));
    const response = await add({ name: "Yaletown store" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: message, code: "receptionist_limit" });
  });

  it("leaves viewers and schedulers out", async () => {
    fixture.denied = true;
    expect((await add({ name: "Yaletown store" })).status).toBe(403);
    expect(fixture.create).not.toHaveBeenCalled();
  });
});
