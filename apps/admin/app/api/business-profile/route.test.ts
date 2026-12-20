import { NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  withOperatorTransaction: vi.fn(),
  requireBusinessMembership: vi.fn(),
  getBusinessPublicProfileSettings: vi.fn(),
  updateBusinessPublicProfile: vi.fn(),
  textReplyNumberInTransaction: vi.fn(),
}));

vi.mock("@/lib/api-helpers", () => ({
  withOperatorTransaction: mocks.withOperatorTransaction,
  asApiResponse: (error: unknown) => (error instanceof NextResponse ? error : NextResponse.json({ error: String(error) }, { status: 500 })),
  readJson: async (request: Request) => await request.json(),
}));
vi.mock("@lobbystack/domain", async (importOriginal) => ({
  hasMinimumRole: (await importOriginal<typeof import("@lobbystack/domain")>()).hasMinimumRole,
  requireBusinessMembership: mocks.requireBusinessMembership,
  getBusinessPublicProfileSettings: mocks.getBusinessPublicProfileSettings,
  updateBusinessPublicProfile: mocks.updateBusinessPublicProfile,
  textReplyNumberInTransaction: mocks.textReplyNumberInTransaction,
}));

import { GET, PUT } from "./route";

const SETTINGS = {
  published: true,
  category: "Dental clinic",
  description: "Family dentistry.",
  address: { line1: "123 Main St", line2: null, city: "Toronto", region: "ON", postalCode: "M5V 2T6", countryCode: "CA" },
  publicEmail: "hello@acmedental.example",
  showPhone: true,
  showHours: true,
  showServices: true,
  showMap: true,
  widgetKeyId: null,
  widgetMode: "chat",
};

const VIEW = { saved: true, slug: "acme-dental", businessName: "Acme Dental", publishedAt: "2026-10-16T20:00:00.000Z", settings: SETTINGS, widgetKeys: [] };

const tx = { name: "tx" };

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", "https://app.example.com");
  mocks.withOperatorTransaction.mockImplementation(async (_request, callback) => callback({ session: { user: { id: "operator" } }, businessId: "business", tx }));
  mocks.getBusinessPublicProfileSettings.mockResolvedValue(VIEW);
  mocks.updateBusinessPublicProfile.mockResolvedValue(VIEW);
  mocks.textReplyNumberInTransaction.mockResolvedValue("+16045550100");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const put = (body: unknown) => new Request("https://app.example.com/api/business-profile?businessId=business", { method: "PUT", body: JSON.stringify(body) });

it("gives every member the settings and the page's address, and says who can change them", async () => {
  mocks.requireBusinessMembership.mockResolvedValue({ role: "business_admin" });
  const admin = await GET(new Request("https://app.example.com/api/business-profile?businessId=business"));
  expect(await admin.json()).toEqual({ ...VIEW, url: "https://app.example.com/profile/acme-dental", canEdit: true, textNumber: null });
  expect(mocks.getBusinessPublicProfileSettings).toHaveBeenCalledWith(tx, { businessId: "business" });

  mocks.requireBusinessMembership.mockResolvedValue({ role: "scheduler" });
  const scheduler = await GET(new Request("https://app.example.com/api/business-profile?businessId=business"));
  expect(await scheduler.json()).toMatchObject({ canEdit: false });
});

it("gives the number the receptionist answers texts at, for a QR sign to invite texts to, only while the deployment answers texts", async () => {
  mocks.requireBusinessMembership.mockResolvedValue({ role: "scheduler" });
  const off = await GET(new Request("https://app.example.com/api/business-profile?businessId=business"));
  expect(await off.json()).toMatchObject({ textNumber: null });
  expect(mocks.textReplyNumberInTransaction).not.toHaveBeenCalled();

  vi.stubEnv("AI_TEXT_REPLIES_ENABLED", "true");
  const on = await GET(new Request("https://app.example.com/api/business-profile?businessId=business"));
  expect(await on.json()).toMatchObject({ textNumber: "+16045550100", canEdit: false });
  expect(mocks.textReplyNumberInTransaction).toHaveBeenCalledWith(tx, { businessId: "business" });
  // The page settings screen keeps what a save answers, so the QR code screen still finds the number after one.
  expect(await (await PUT(put(SETTINGS))).json()).toMatchObject({ textNumber: "+16045550100", canEdit: true });

  // No number the receptionist answers texts at, such as one outside Canada: nothing to print.
  mocks.textReplyNumberInTransaction.mockResolvedValue(null);
  expect(await (await GET(new Request("https://app.example.com/api/business-profile?businessId=business"))).json()).toMatchObject({ textNumber: null });
});

it("saves the settings as an owner or admin", async () => {
  const response = await PUT(put({ ...SETTINGS, category: "  Dental   clinic ", address: { ...SETTINGS.address, countryCode: "ca" } }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ url: "https://app.example.com/profile/acme-dental", canEdit: true });
  expect(mocks.withOperatorTransaction).toHaveBeenCalledWith(expect.any(Request), expect.any(Function), { minimumRole: "business_admin" });
  expect(mocks.updateBusinessPublicProfile).toHaveBeenCalledWith(tx, {
    businessId: "business",
    userId: "operator",
    settings: { ...SETTINGS, address: { ...SETTINGS.address, countryCode: "CA" } },
  });
});

it("saves the page's Talk button, and the chat for a dashboard that sends no choice", async () => {
  expect((await PUT(put({ ...SETTINGS, widgetMode: "talk" }))).status).toBe(200);
  expect(mocks.updateBusinessPublicProfile).toHaveBeenLastCalledWith(tx, expect.objectContaining({ settings: expect.objectContaining({ widgetMode: "talk" }) }));

  // A dashboard loaded before the choice existed saves the page as it was: with the chat.
  const { widgetMode: _left, ...older } = SETTINGS;
  expect((await PUT(put(older))).status).toBe(200);
  expect(mocks.updateBusinessPublicProfile).toHaveBeenLastCalledWith(tx, expect.objectContaining({ settings: expect.objectContaining({ widgetMode: "chat" }) }));

  expect((await PUT(put({ ...SETTINGS, widgetMode: "both" }))).status).toBe(400);
});

it("names the field that can't be saved", async () => {
  const response = await PUT(put({ ...SETTINGS, publicEmail: "not an email" }));
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Enter an email address such as hello@example.com.", code: "public_profile_invalid", field: "publicEmail" });
  expect(mocks.updateBusinessPublicProfile).not.toHaveBeenCalled();

  const extra = await PUT(put({ ...SETTINGS, slug: "someone-else" }));
  expect(extra.status).toBe(400);
  expect(mocks.updateBusinessPublicProfile).not.toHaveBeenCalled();
});
