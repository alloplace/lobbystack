import { NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  withOperatorTransaction: vi.fn(),
  requireBusinessMembership: vi.fn(),
  loadTextReplyModeInTransaction: vi.fn(),
  saveTextReplyModeInTransaction: vi.fn(),
  textsFromCanadianNumberInTransaction: vi.fn(),
}));

vi.mock("@/lib/api-helpers", () => ({
  withOperatorTransaction: mocks.withOperatorTransaction,
  asApiResponse: (error: unknown) => (error instanceof NextResponse ? error : NextResponse.json({ error: String(error) }, { status: 500 })),
  jsonError: (message: string, status: number, code: string) => NextResponse.json({ error: message, code }, { status }),
  readJson: async (request: Request) => await request.json(),
}));
vi.mock("@lobbystack/domain", async (importOriginal) => ({
  hasMinimumRole: (await importOriginal<typeof import("@lobbystack/domain")>()).hasMinimumRole,
  requireBusinessMembership: mocks.requireBusinessMembership,
  loadTextReplyModeInTransaction: mocks.loadTextReplyModeInTransaction,
  saveTextReplyModeInTransaction: mocks.saveTextReplyModeInTransaction,
  textsFromCanadianNumberInTransaction: mocks.textsFromCanadianNumberInTransaction,
}));

import { GET, PUT } from "./route";

const tx = { name: "tx" };
const url = "https://app.example.com/api/text-reply-settings?businessId=business";

beforeEach(() => {
  vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
  mocks.withOperatorTransaction.mockImplementation(async (_request, callback) => callback({ session: { user: { id: "operator" } }, businessId: "business", tx }));
  mocks.loadTextReplyModeInTransaction.mockResolvedValue("off");
  mocks.textsFromCanadianNumberInTransaction.mockResolvedValue(true);
  mocks.saveTextReplyModeInTransaction.mockImplementation(async (_tx, input) => ({ mode: input.mode, keptWithTeam: input.mode === "always" ? 2 : 0 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const put = (body: unknown) => new Request(url, { method: "PUT", body: JSON.stringify(body) });

it("gives every member the business's Answer texts setting, and says who can change it", async () => {
  mocks.requireBusinessMembership.mockResolvedValue({ role: "business_admin" });
  expect(await (await GET(new Request(url))).json()).toEqual({ mode: "off", canEdit: true, canadianNumber: true });
  expect(mocks.loadTextReplyModeInTransaction).toHaveBeenCalledWith(tx, { businessId: "business" });

  mocks.requireBusinessMembership.mockResolvedValue({ role: "scheduler" });
  mocks.loadTextReplyModeInTransaction.mockResolvedValue("always");
  expect(await (await GET(new Request(url))).json()).toEqual({ mode: "always", canEdit: false, canadianNumber: true });
});

it("says when the business doesn't text from a Canadian local number, which the receptionist answers only on for now", async () => {
  mocks.requireBusinessMembership.mockResolvedValue({ role: "business_owner" });
  mocks.textsFromCanadianNumberInTransaction.mockResolvedValue(false);
  expect(await (await GET(new Request(url))).json()).toMatchObject({ canadianNumber: false });
  expect(mocks.textsFromCanadianNumberInTransaction).toHaveBeenCalledWith(tx, { businessId: "business" });
});

it("saves always or off as an owner or admin, records who did and says how many conversations stay with the team", async () => {
  const on = await PUT(put({ mode: "always" }));
  expect(on.status).toBe(200);
  expect(await on.json()).toEqual({ mode: "always", keptWithTeam: 2, canEdit: true });
  expect(mocks.withOperatorTransaction).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
  expect(mocks.saveTextReplyModeInTransaction).toHaveBeenCalledWith(tx, { businessId: "business", mode: "always", audit: { actorUserId: "operator" } });

  expect(await (await PUT(put({ mode: "off" }))).json()).toEqual({ mode: "off", keptWithTeam: 0, canEdit: true });
});

it("refuses a mode it doesn't know, or anything else", async () => {
  for (const body of [{ mode: "outside_hours" }, { mode: "on" }, {}, { mode: "always", extra: true }, "always", null]) {
    const response = await PUT(put(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "text_reply_settings_invalid" });
  }
  expect(mocks.saveTextReplyModeInTransaction).not.toHaveBeenCalled();
});

it("answers 404, reading and saving nothing, while the deployment's switch is off", async () => {
  for (const value of ["false", ""]) {
    vi.stubEnv("AI_TEXT_REPLIES_ENABLED", value);
    expect((await GET(new Request(url))).status).toBe(404);
    expect((await PUT(put({ mode: "always" }))).status).toBe(404);
  }
  expect(mocks.withOperatorTransaction).not.toHaveBeenCalled();
});
