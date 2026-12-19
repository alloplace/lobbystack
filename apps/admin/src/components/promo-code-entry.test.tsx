// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingCodeView, BillingTopUpCodeView } from "@lobbystack/shared";
import { isUpgradeInProgress, setUpgradeInProgress } from "@/lib/upgrade-in-progress";
import { PromoCodeEntry } from "./promo-code-entry";

const translate = vi.hoisted(() => vi.fn((key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: translate }) }));
const toast = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const view: BillingCodeView = {
  code: "SALONS-2026",
  plan: "salons-half-off",
  tier: "starter",
  names: { en: "Salons half off" },
  discount: { type: "percentage", basis_points: 5000, duration: "repeating", duration_in_months: 3 },
  currency: "cad",
  current: false,
  prices: [{ interval: "monthly", cents: 2900, discountedCents: 1450, checkoutAvailable: true }, { interval: "annual", cents: 29000, discountedCents: 14500, checkoutAvailable: false }],
  included: { voiceSeconds: 18_000, alertSmsSegments: 50, outboundCallAttempts: 20, chatAiUnits: 50, aiSmsSegments: 150, knowledgeStorageBytes: 10 * 1024 ** 2, businessNumbers: 1, receptionists: 1 },
  moreThanTier: ["voiceSeconds", "knowledgeStorageBytes"],
};
const topUpView: BillingTopUpCodeView = {
  kind: "top_up",
  code: "SPRING-HOURS",
  gives: { voiceSeconds: 3_600, alertSmsSegments: 0, outboundCallAttempts: 10, chatAiUnits: 0 },
  days: 30,
  usedHere: false,
  usedByYou: false,
};
let store: Record<string, string> = {};
const clients: QueryClient[] = [];
beforeEach(() => {
  store = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
  });
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; window.history.replaceState(null, "", "/"); vi.unstubAllGlobals(); vi.clearAllMocks(); });

function setup(answer: (url: string, init?: RequestInit) => Response, props: { changesPlan?: boolean; leavesPacks?: { minutesLeft: number } | null } = {}) {
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, href: window.location.href, assign });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => answer(url, init));
  vi.stubGlobal("fetch", fetchMock);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); clients.push(client);
  render(<QueryClientProvider client={client}><PromoCodeEntry businessId="business" {...props} /></QueryClientProvider>);
  return { assign, fetchMock };
}
const body = (init?: RequestInit) => JSON.parse(String(init?.body)) as Record<string, unknown>;

describe("Have a promo code?", () => {
  it("shows the plan a typed code unlocks and buys it at the discounted price", async () => {
    const { assign, fetchMock } = setup((url, init) => {
      if (url.startsWith("/api/billing/promo?")) return Response.json(view);
      if (url === "/api/billing/checkout" && init?.method === "POST") return Response.json({ requestId: "promo-checkout" });
      return Response.json({ status: "ready", checkoutUrl: "https://checkout.example/promo", error: null, synced: false, refusal: null });
    });
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.link" }));
    await userEvent.type(screen.getByLabelText("billing.promo.label"), "salons-2026");
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.apply" }));
    await screen.findByText("CA$14.50");
    expect(screen.getByText("CA$29").className).toContain("line-through");
    // The plan's own allowances, those above Starter's marked.
    const voice = screen.getByText('billing.currentPlan.includedVoice {"count":300}').closest("li")!;
    expect(voice.textContent).toContain("billing.promo.moreThanTier");
    expect(screen.getByText('billing.currentPlan.includedStorage {"amount":"10","unit":"MB"}').closest("li")!.textContent).toContain("billing.promo.moreThanTier");
    expect(screen.getByText('billing.currentPlan.includedSms {"count":50}').closest("li")!.textContent).not.toContain("billing.promo.moreThanTier");
    expect(screen.getByText('billing.currentPlan.includedReceptionists {"count":1}').closest("li")!.textContent).not.toContain("billing.promo.moreThanTier");
    expect(body(fetchMock.mock.calls[0]![1])).toEqual({ code: "salons-2026" });
    expect(screen.getByRole("button", { name: "billing.promo.unavailable" }).hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.subscribe.monthly" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.example/promo"), { timeout: 3_000 });
    const checkout = fetchMock.mock.calls.find(([url, init]) => url === "/api/billing/checkout" && init?.method === "POST");
    expect(body(checkout![1])).toEqual({ businessId: "business", target: "starter", billingInterval: "monthly", promoCode: "SALONS-2026" });
  });

  it("says when a promo plan includes more receptionists than its tier", async () => {
    setup((url) => url.startsWith("/api/billing/promo?") ? Response.json({ ...view, included: { ...view.included, receptionists: 3 }, moreThanTier: ["receptionists"] }) : Response.json({}));
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.link" }));
    await userEvent.type(screen.getByLabelText("billing.promo.label"), "salons-2026");
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.apply" }));
    const receptionists = (await screen.findByText('billing.currentPlan.includedReceptionists {"count":3}')).closest("li")!;
    expect(receptionists.textContent).toContain("billing.promo.moreThanTier");
    expect(screen.getByText('billing.currentPlan.includedVoice {"count":300}').closest("li")!.textContent).not.toContain("billing.promo.moreThanTier");
  });

  it("warns a business with packs that the code's plan ends them and the minutes left on them", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    setup((url) => url.startsWith("/api/billing/promo?") ? Response.json(view) : Response.json({}), { leavesPacks: { minutesLeft: 1_250 } });
    expect(await screen.findByText('billing.upgradeDialog.endsPacks {"count":1250,"minutes":"1,250"}')).toBeTruthy();
  });

  it("says nothing about packs to a business without any, or for the plan it already has", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    setup((url) => url.startsWith("/api/billing/promo?") ? Response.json(view) : Response.json({}));
    await screen.findByRole("button", { name: "billing.promo.subscribe.monthly" });
    expect(screen.queryByText(/^billing\.upgradeDialog\.endsPacks/)).toBeNull();
    cleanup();
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    setup((url) => url.startsWith("/api/billing/promo?") ? Response.json({ ...view, current: true }) : Response.json({}), { leavesPacks: { minutesLeft: 1_250 } });
    await screen.findByText("billing.promo.errors.current");
    expect(screen.queryByText(/^billing\.upgradeDialog\.endsPacks/)).toBeNull();
  });

  it("checks a promo link's code at once and forgets it when it doesn't work", async () => {
    window.history.replaceState(null, "", "/settings/plan?promo=nope-1234");
    setup(() => Response.json({ error: "That code isn't valid.", code: "promo_invalid" }, { status: 400 }));
    await screen.findByText("billing.promo.errors.invalid");
    expect(screen.getByLabelText<HTMLInputElement>("billing.promo.label").value).toBe("NOPE-1234");
    expect(store["lobbystack.billing.promoCode"]).toBeUndefined();
  });

  it("forgets a promo link's code for the plan the business already has", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    setup(() => Response.json({ ...view, current: true }));
    await screen.findByText("billing.promo.errors.current");
    expect(screen.queryByRole("button", { name: "billing.promo.subscribe.monthly" })).toBeNull();
    expect(store["lobbystack.billing.promoCode"]).toBeUndefined();
  });

  it("asks for a billing email when Polar has theirs for another business, and buys the plan with it", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    let posts = 0;
    const { assign, fetchMock } = setup((url, init) => {
      if (url.startsWith("/api/billing/promo?")) return Response.json(view);
      if (url === "/api/billing/checkout" && init?.method === "POST") return Response.json({ requestId: `promo-checkout-${++posts}` });
      return posts === 1
        ? Response.json({ status: "error", checkoutUrl: null, error: "Polar already has a customer with this email for another business.", synced: false, refusal: "billing_email_taken" })
        : Response.json({ status: "ready", checkoutUrl: "https://checkout.example/promo", error: null, synced: false, refusal: null });
    });
    await userEvent.click(await screen.findByRole("button", { name: "billing.promo.subscribe.monthly" }));
    expect(await screen.findByText("billing.toast.planChangeRefused.billing_email_taken")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("billing.billingEmail.label"), "billing@example.com");
    await userEvent.click(screen.getByRole("button", { name: "billing.billingEmail.submit" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.example/promo"), { timeout: 3_000 });
    const checkouts = fetchMock.mock.calls.filter(([url, init]) => url === "/api/billing/checkout" && init?.method === "POST").map(([, init]) => body(init));
    expect(checkouts).toEqual([{ businessId: "business", target: "starter", billingInterval: "monthly", promoCode: "SALONS-2026" }, { businessId: "business", target: "starter", billingInterval: "monthly", promoCode: "SALONS-2026", billingEmail: "billing@example.com" }]);
  });

  it("moves a paying business's subscription without a checkout page", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    const { assign } = setup((url, init) => {
      if (url.startsWith("/api/billing/promo?")) return Response.json(view);
      if (url === "/api/billing/checkout" && init?.method === "POST") return Response.json({ requestId: "promo-change" });
      return Response.json({ status: "changed", checkoutUrl: null, error: null, synced: true, refusal: null, providerName: "Polar" });
    }, { changesPlan: true });
    await userEvent.click(await screen.findByRole("button", { name: "billing.promo.change.monthly" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("billing.toast.planChanged {\"provider\":\"Polar\"}"));
    await screen.findByRole("button", { name: "billing.promo.link" });
    expect(assign).not.toHaveBeenCalled();
    expect(store["lobbystack.billing.promoCode"]).toBeUndefined();
  });

  it("holds off the leaving survey while a code's plan change waits for Polar, without clearing the upgrade dialog's hold", async () => {
    store["lobbystack.billing.promoCode"] = "SALONS-2026";
    setup((url, init) => {
      if (url.startsWith("/api/billing/promo?")) return Response.json(view);
      if (url === "/api/billing/checkout" && init?.method === "POST") return Response.json({ requestId: "promo-change" });
      return Response.json({ status: "changed", checkoutUrl: null, error: null, synced: false, refusal: null, providerName: "Polar" });
    }, { changesPlan: true });
    const change = await screen.findByRole("button", { name: "billing.promo.change.monthly" });
    expect(isUpgradeInProgress()).toBe(false);
    setUpgradeInProgress(true);
    await userEvent.click(change);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("billing.toast.planChanged {\"provider\":\"Polar\"}"));
    setUpgradeInProgress(false);
    expect(isUpgradeInProgress()).toBe(true);
    cleanup();
    expect(isUpgradeInProgress()).toBe(false);
  });

  describe("a top-up code", () => {
    it("shows what it adds on top of the plan and adds it at once, without a checkout", async () => {
      const { fetchMock } = setup((url, init) => {
        if (url.startsWith("/api/billing/promo?")) return Response.json(topUpView);
        if (url.startsWith("/api/billing/top-ups?") && init?.method === "POST") return Response.json({ topUp: { id: "top-up" } }, { status: 201 });
        return Response.json({}, { status: 404 });
      });
      await userEvent.click(screen.getByRole("button", { name: "billing.promo.link" }));
      await userEvent.type(screen.getByLabelText("billing.promo.label"), "spring-hours");
      await userEvent.click(screen.getByRole("button", { name: "billing.promo.apply" }));
      await screen.findByText('billing.topUps.amounts.voice {"count":60,"amount":"60"}');
      // Only what it gives: an hour of calls and ten transfers, for 30 days, and the plan stays.
      expect(screen.getByText('billing.topUps.amounts.transfers {"count":10,"amount":"10"}')).toBeTruthy();
      expect(screen.queryByText(/billing\.topUps\.amounts\.(sms|chats)/)).toBeNull();
      expect(screen.getByText('billing.topUps.code.lasts {"count":30}')).toBeTruthy();
      expect(screen.getByText("billing.topUps.code.planStays")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /billing\.promo\.subscribe/ })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "billing.topUps.code.add" }));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("billing.topUps.code.added"));
      const add = fetchMock.mock.calls.find(([url]) => url.startsWith("/api/billing/top-ups?"));
      expect(add![0]).toBe("/api/billing/top-ups?businessId=business");
      expect(body(add![1])).toEqual({ code: "SPRING-HOURS" });
      expect(fetchMock.mock.calls.some(([url]) => url.startsWith("/api/billing/checkout"))).toBe(false);
      // Added, the field closes back to its link.
      expect(await screen.findByRole("button", { name: "billing.promo.link" })).toBeTruthy();
      expect(isUpgradeInProgress()).toBe(false);
    });

    it("says the business already added it, and forgets a link's code for it", async () => {
      store["lobbystack.billing.promoCode"] = "SPRING-HOURS";
      setup(() => Response.json({ ...topUpView, usedHere: true }));
      await screen.findByText("billing.topUps.code.usedHere");
      expect(screen.queryByRole("button", { name: "billing.topUps.code.add" })).toBeNull();
      expect(store["lobbystack.billing.promoCode"]).toBeUndefined();
    });

    it("says so when someone else on the team added it first", async () => {
      setup((url, init) => {
        if (url.startsWith("/api/billing/promo?")) return Response.json(topUpView);
        if (url.startsWith("/api/billing/top-ups?") && init?.method === "POST") return Response.json({ error: "This code was already added.", code: "promo_used" }, { status: 409 });
        return Response.json({}, { status: 404 });
      });
      await userEvent.click(screen.getByRole("button", { name: "billing.promo.link" }));
      await userEvent.type(screen.getByLabelText("billing.promo.label"), "spring-hours");
      await userEvent.click(screen.getByRole("button", { name: "billing.promo.apply" }));
      await userEvent.click(await screen.findByRole("button", { name: "billing.topUps.code.add" }));
      await screen.findByText("billing.topUps.code.usedError");
      expect(toast.success).not.toHaveBeenCalled();
    });
  });
});
