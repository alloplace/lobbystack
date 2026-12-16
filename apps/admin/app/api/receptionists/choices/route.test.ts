import { beforeEach, expect, it, vi } from "vitest";

import { receptionistChoice } from "@/lib/receptionist-testing";

type Domain = typeof import("@lobbystack/domain");
const fixture = vi.hoisted(() => ({ options: vi.fn(), choices: vi.fn<Domain["listReceptionistChoicesInTransaction"]>(), streets: vi.fn<Domain["receptionistStreetsInTransaction"]>() }));
const tx = vi.hoisted(() => ({ name: "tx" }));
vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (_request: Request, callback: (input: unknown) => unknown, options: unknown) => {
    fixture.options(options);
    return await callback({ session: { user: { id: "viewer" } }, businessId: "business", tx });
  },
}));
vi.mock("@lobbystack/domain", async (original) => ({ ...await original<typeof import("@lobbystack/domain")>(), listReceptionistChoicesInTransaction: fixture.choices, receptionistStreetsInTransaction: fixture.streets }));
import { GET } from "./route";

beforeEach(() => vi.clearAllMocks());

it("gives every picker the receptionists that aren't archived, in the business's order, with the street of each one's own location, to anyone on the team", async () => {
  const receptionists = [receptionistChoice({ id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", isDefault: true }), receptionistChoice({ id: "00000000-0000-4000-8000-0000000000b2", name: "Gastown store", handle: "gastown", sortOrder: 1 })];
  fixture.choices.mockResolvedValue(receptionists);
  fixture.streets.mockResolvedValue(new Map([["00000000-0000-4000-8000-0000000000b2", "100 Sample Street"]]));
  const response = await GET(new Request("http://localhost:3000/api/receptionists/choices?businessId=business"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ receptionists: [{ ...receptionists[0], street: null }, { ...receptionists[1], street: "100 Sample Street" }] });
  expect(fixture.choices).toHaveBeenCalledWith(tx, { businessId: "business" });
  expect(fixture.streets).toHaveBeenCalledWith(tx, { businessId: "business" });
  expect(fixture.options).toHaveBeenCalledWith(undefined);
});
