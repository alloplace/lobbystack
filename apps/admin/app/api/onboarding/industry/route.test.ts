import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What finishing onboarding saves is the domain's (starterKnowledge.integration.test.ts);
// this checks what the route hands over, and that it stays shut while the switch is off.
const mocks = vi.hoisted(() => ({ requireOperatorBusiness: vi.fn(), submit: vi.fn(), enabled: vi.fn() }));
vi.mock("@/lib/api-helpers", async (original) => ({ ...await original<typeof import("@/lib/api-helpers")>(), requireOperatorBusiness: mocks.requireOperatorBusiness }));
vi.mock("@/lib/domain-context", () => ({ createDomainContext: () => ({ db: "app-db" }) }));
vi.mock("@lobbystack/domain", async (original) => ({ ...await original<typeof import("@lobbystack/domain")>(), submitOnboardingIndustry: mocks.submit, isStarterKnowledgeEnabled: mocks.enabled }));

import { POST } from "./route";

const post = (body: unknown) => new Request("https://app.example.test/api/onboarding/industry?businessId=business-1", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  mocks.enabled.mockReturnValue(true);
  mocks.requireOperatorBusiness.mockResolvedValue({ session: { user: { id: "user-1" } }, businessId: "business-1" });
  mocks.submit.mockImplementation(async (_context, input) => ({ industry: input.industry, starterKnowledge: input.industry !== null && input.starterKnowledge }));
});
afterEach(() => { vi.resetAllMocks(); });

describe("finishing onboarding on the industry step", () => {
  it("hands over the industry, the starter answers choice and the referral code", async () => {
    const response = await POST(post({ industry: "strata_management", starterKnowledge: false, referralCode: "FRIEND" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, stage: "complete", industry: "strata_management", starterKnowledge: false });
    expect(mocks.submit).toHaveBeenCalledWith({ db: "app-db" }, { userId: "user-1", businessId: "business-1", industry: "strata_management", starterKnowledge: false, referralCode: "FRIEND" });
  });

  it("leaves out an answer to how they heard about the app, which a page loaded before the question went still sends", async () => {
    const response = await POST(post({ industry: "strata_management", starterKnowledge: true, source: "google", referralCode: null }));
    expect(response.status).toBe(200);
    expect(mocks.submit).toHaveBeenCalledWith({ db: "app-db" }, { userId: "user-1", businessId: "business-1", industry: "strata_management", starterKnowledge: true, referralCode: null });
  });

  it("adds the starter answers unless asked not to, and takes a null industry as Skip", async () => {
    await POST(post({ industry: "other" }));
    expect(mocks.submit).toHaveBeenLastCalledWith({ db: "app-db" }, { userId: "user-1", businessId: "business-1", industry: "other", starterKnowledge: true, referralCode: null });
    const skipped = await POST(post({ industry: null }));
    expect(await skipped.json()).toMatchObject({ industry: null, starterKnowledge: false });
  });

  it.each([[{}], [{ industry: 7 }], [{ industry: "" }], [{ industry: "other", starterKnowledge: "yes" }], [null]])("refuses %j before reaching the domain", async (body) => {
    expect((await POST(post(body))).status).toBe(400);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("answers 404 while industry starter knowledge is switched off", async () => {
    mocks.enabled.mockReturnValue(false);
    expect((await POST(post({ industry: "other" }))).status).toBe(404);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});
