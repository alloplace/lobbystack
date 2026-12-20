import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), refresh: vi.fn(), view: vi.fn(), context: { db: {} } }));
vi.mock("@lobbystack/db", () => ({ businessContextSnapshots: {}, businesses: {}, withBusinessTransaction: mocks.read }));
vi.mock("@lobbystack/domain", async () => ({
  getCachedReceptionistSnapshot: mocks.view,
  refreshBusinessSnapshot: mocks.refresh,
  snapshotForReceptionist: (await import("../../../../packages/domain/src/snapshot")).snapshotForReceptionist,
}));
vi.mock("./api-helpers", () => ({ getWorkerDatabase: () => ({ db: {} }) }));
vi.mock("./domain-context", () => ({ createWorkerDomainContext: () => mocks.context }));
import { runtimeLocales } from "@lobbystack/shared";

import { loadValidBusinessSnapshot, loadValidReceptionistSnapshot } from "./business-snapshot";

const snapshot = {
  businessId: "11111111-1111-4111-8111-111111111111", version: "1", generatedAt: new Date().toISOString(),
  displayName: "Certification", timezone: "UTC", defaultLocale: "en", businessType: "clinic",
  greeting: "Hello", voiceInstructions: "Be helpful", smsInstructions: "", chatInstructions: "Be helpful", summary: "Clinic",
  bookingPolicy: "Confirm availability", knowledgeDigest: "", transferPolicy: { mode: "never" },
  hours: [], closures: [], services: [], contactChannels: {},
};
describe("voice snapshot readiness", () => {
  it("overrides stale cached consent with the current tenant preference", async () => {
    const chain = { from: () => chain, innerJoin: () => chain, where: () => chain, orderBy: () => chain, limit: async () => [{ snapshot: { ...snapshot, telemetryEnabled: true }, telemetryEnabled: false }] };
    mocks.read.mockImplementation(async (_database, _context, read) => read({ select: () => chain }));
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).resolves.toMatchObject({ telemetryEnabled: false });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("preserves curated evidence and customer rules through validated API transport", async () => {
    const knowledgeSnippets = [{ id: "snippet", title: "Programme populaire", content: "Le BAA est notre programme le plus populaire.", tags: [], priority: 75 }];
    const rules = [{ id: "rule", title: "Callbacks", content: "Offer to take a callback message.", order: 1 }];
    mocks.read.mockResolvedValueOnce({ ...snapshot, knowledgeSnippets, rules, legalName: "HEC Montréal", telemetryEnabled: false, services: [{ id: "22222222-2222-4222-8222-222222222222", name: "Consultation", durationMinutes: 30, localizedNames: { fr: "Consultation française" } }] });
    const transported = JSON.parse(JSON.stringify(await loadValidBusinessSnapshot(snapshot.businessId)));
    expect(transported.knowledgeSnippets).toEqual(knowledgeSnippets);
    expect(transported.rules).toEqual(rules);
    expect(transported.legalName).toBe("HEC Montréal");
    expect(transported.telemetryEnabled).toBe(false);
    expect(transported.services[0].localizedNames.fr).toBe("Consultation française");
  });
  beforeEach(() => { mocks.read.mockReset(); mocks.refresh.mockReset(); });
  // The snapshot contract keeps its own copy of the list, so a language added to one must be added to the other.
  it.each(runtimeLocales)("takes a snapshot of a business whose calls open in %s", async (defaultLocale) => {
    mocks.read.mockResolvedValueOnce({ ...snapshot, defaultLocale });
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).resolves.toMatchObject({ defaultLocale });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("generates a missing snapshot before the first voice session", async () => {
    mocks.read.mockResolvedValueOnce(null).mockResolvedValueOnce(snapshot);
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).resolves.toMatchObject({ businessId: snapshot.businessId });
    expect(mocks.refresh).toHaveBeenCalledWith(mocks.context, { businessId: snapshot.businessId });
  });
  it("rebuilds a schema-valid snapshot that belongs to another business", async () => {
    mocks.read.mockResolvedValueOnce({ ...snapshot, businessId: "22222222-2222-4222-8222-222222222222" }).mockResolvedValueOnce(snapshot);
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).resolves.toMatchObject({ businessId: snapshot.businessId });
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
  it("refuses a rebuilt snapshot with a mismatched business identity", async () => {
    mocks.read.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...snapshot, businessId: "22222222-2222-4222-8222-222222222222" });
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).rejects.toThrow("identity mismatch");
  });
  it("reuses an existing valid snapshot without rebuilding it", async () => {
    mocks.read.mockResolvedValueOnce(snapshot);
    await expect(loadValidBusinessSnapshot(snapshot.businessId)).resolves.toMatchObject({ businessId: snapshot.businessId });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("a receptionist's view for a call", () => {
  const frontDeskId = "00000000-0000-4000-8000-0000000000a1";
  const kitsilanoId = "00000000-0000-4000-8000-0000000000a2";
  const view = { ...snapshot, greeting: "Hi, Kitsilano store.", telemetryEnabled: true, receptionist: { id: kitsilanoId, name: "Kitsilano", description: "", isDefault: false } };
  // The business's consent, and its newest snapshot when a test gives one.
  function database(input: { consent: boolean; latest?: unknown }) {
    mocks.read.mockImplementation(async (_database: unknown, _context: unknown, run: (tx: unknown) => unknown) => {
      let joined = false;
      const chain = {
        from: () => chain, where: () => chain, orderBy: () => chain,
        innerJoin: () => { joined = true; return chain; },
        limit: async () => (joined ? (input.latest ? [{ snapshot: input.latest, telemetryEnabled: input.consent }] : []) : [{ telemetryEnabled: input.consent }]),
      };
      return await run({ select: () => chain });
    });
  }
  beforeEach(() => { mocks.read.mockReset(); mocks.refresh.mockReset(); mocks.view.mockReset(); });

  it("reads only the receptionist's view, with consent read from the business as the call starts", async () => {
    database({ consent: false });
    mocks.view.mockResolvedValue(view);
    const loaded = await loadValidReceptionistSnapshot(snapshot.businessId, { receptionistId: kitsilanoId, cameFromReceptionistId: kitsilanoId });
    expect(loaded).toMatchObject({ greeting: "Hi, Kitsilano store.", telemetryEnabled: false, receptionist: { id: kitsilanoId } });
    expect(mocks.view).toHaveBeenCalledWith(mocks.context, { businessId: snapshot.businessId, receptionistId: kitsilanoId, cameFromReceptionistId: kitsilanoId });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  // A browser call's prompt keeps to one property, names the listing a sign came from and gives its own hours only from what the check keeps.
  it("keeps a listing view's marks, location, details, own hours and the listing it answers for through the check", async () => {
    database({ consent: true });
    const listingView = {
      ...view,
      listing: true,
      inactiveListing: { name: "22 Other Road", place: "22 Other Road, Burnaby" },
      location: { address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" }, summary: "Corner unit.", listing: { listPrice: 1_250_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2 } },
      hours: [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }],
      ownHours: true,
    };
    mocks.view.mockResolvedValue(listingView);
    const loaded = await loadValidReceptionistSnapshot(snapshot.businessId, { receptionistId: kitsilanoId });
    expect(loaded).toEqual({ ...listingView, telemetryEnabled: true });
    // A borrowed business address keeps its mark, so the prompt gives it no precedence.
    const borrowed = { ...view, location: { address: listingView.location.address, fromBusiness: true } };
    mocks.view.mockResolvedValue(borrowed);
    await expect(loadValidReceptionistSnapshot(snapshot.businessId, { receptionistId: kitsilanoId })).resolves.toMatchObject({ location: { fromBusiness: true } });
  });

  it("cuts the business's checked snapshot when the view is missing or doesn't pass", async () => {
    const latest = { ...snapshot, displayName: "From the business's snapshot", receptionists: [
      { id: frontDeskId, name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all", greeting: "Hello", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [] },
    ] };
    database({ consent: true, latest });
    for (const found of [null, { ...view, businessId: "22222222-2222-4222-8222-222222222222" }, { ...view, greeting: 42 }]) {
      mocks.view.mockResolvedValueOnce(found);
      const loaded = await loadValidReceptionistSnapshot(snapshot.businessId, { receptionistId: kitsilanoId });
      // The default answers for a receptionist the business's snapshot doesn't have.
      expect(loaded).toMatchObject({ displayName: "From the business's snapshot", telemetryEnabled: true, receptionist: { id: frontDeskId } });
      expect(loaded).not.toHaveProperty("receptionists");
    }
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
