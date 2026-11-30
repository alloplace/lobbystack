import { NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  withOperatorTransaction: vi.fn(),
  requireBusinessMembership: vi.fn(),
  loadTranslationLocaleInTransaction: vi.fn(),
  saveTranslationLocaleInTransaction: vi.fn(),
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
  loadTranslationLocaleInTransaction: mocks.loadTranslationLocaleInTransaction,
  saveTranslationLocaleInTransaction: mocks.saveTranslationLocaleInTransaction,
}));

import { GET, PUT } from "./route";

const tx = { name: "tx" };
const url = "https://app.example.com/api/translation-settings?businessId=business";

beforeEach(() => {
  mocks.withOperatorTransaction.mockImplementation(async (_request, callback) => callback({ session: { user: { id: "operator" } }, businessId: "business", tx }));
  mocks.loadTranslationLocaleInTransaction.mockResolvedValue("en");
  mocks.saveTranslationLocaleInTransaction.mockImplementation(async (_tx, input) => input.locale);
});

afterEach(() => {
  vi.resetAllMocks();
});

const put = (body: unknown) => new Request(url, { method: "PUT", body: JSON.stringify(body) });

it("gives every member the business's translation language, and says who can change it", async () => {
  mocks.requireBusinessMembership.mockResolvedValue({ role: "business_admin" });
  expect(await (await GET(new Request(url))).json()).toEqual({ locale: "en", canEdit: true });
  expect(mocks.loadTranslationLocaleInTransaction).toHaveBeenCalledWith(tx, { businessId: "business" });

  mocks.requireBusinessMembership.mockResolvedValue({ role: "scheduler" });
  mocks.loadTranslationLocaleInTransaction.mockResolvedValue(null);
  expect(await (await GET(new Request(url))).json()).toEqual({ locale: null, canEdit: false });
});

it("saves another language, or Off, as an owner or admin, and records who did", async () => {
  const french = await PUT(put({ locale: "fr" }));
  expect(french.status).toBe(200);
  expect(await french.json()).toEqual({ locale: "fr", canEdit: true });
  expect(mocks.withOperatorTransaction).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
  expect(mocks.saveTranslationLocaleInTransaction).toHaveBeenCalledWith(tx, { businessId: "business", locale: "fr", audit: { actorUserId: "operator" } });

  expect(await (await PUT(put({ locale: null }))).json()).toEqual({ locale: null, canEdit: true });
});

it("refuses a language calls don't open in, or anything else", async () => {
  for (const body of [{ locale: "sr" }, { locale: "es-MX" }, {}, { locale: "en", extra: true }, "en"]) {
    const response = await PUT(put(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "translation_settings_invalid" });
  }
  expect(mocks.saveTranslationLocaleInTransaction).not.toHaveBeenCalled();
});
