// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { builtInBillingPlanLimits, builtInBillingPlanList, type BillingCodeView, type BillingPlanLimits, type BillingPlanList, type BillingPlanSlug, type BillingPromoPlanView, type BillingTopUpHolding } from "@lobbystack/shared";
import { PLAN_CHANGE_SYNC_MS } from "@/lib/billing-plans";
import { LivePlanSurface } from "./live-plan-surface";
import { UpgradePlanDialogProvider } from "./upgrade-plan-dialog-context";
const route = vi.hoisted(() => ({ router: { replace: vi.fn() }, search: new URLSearchParams() }));
const translate = vi.hoisted(() => vi.fn((key: string) => key));
vi.mock("next/navigation", () => ({ useRouter: () => route.router, useSearchParams: () => route.search }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: translate }) }));
const clients: QueryClient[] = [];
beforeEach(() => { route.search = new URLSearchParams(); vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });
function setup({ provider = "polar", planActions = false, paymentActionUrl = null as string | null, cancelsAt = null as string | null, nextChange = null as Record<string, unknown> | null, synced = false, checkoutFails = false, billingFails = false, plan = "pro" as BillingPlanSlug, admin = true, configured = false, transactions = false, accountMissing = false, interval = "monthly", plans = builtInBillingPlanList() as BillingPlanList, limits = undefined as BillingPlanLimits | undefined, promoPlan = null as BillingPromoPlanView | null, packStatus = "paid", packEnded = null as "replaced" | "refunded" | null, packReplies = [] as Array<Record<string, unknown>>, topUpCheckout = "paid", topUpEnded = null as "refunded" | null, extra = {} as Record<string, unknown> } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true }] });
  const billing = { provider, providerName: provider === "stripe" ? "Stripe" : "Polar", planActions, cancelsAt, nextChange, paymentActionUrl, permissions: { hasBillingManagementAccess: admin, hasCheckoutAccess: admin, hasCustomerPortalAccess: admin }, effectivePlan: accountMissing ? "free_cloud" : plan, limits: limits ?? builtInBillingPlanLimits[accountMissing ? "free_cloud" : plan], promoPlan, account: accountMissing ? null : { plan, billingInterval: interval, subscriptionState: "active", overageSpendingCapCents: null }, plans, availableCheckoutPlans: configured ? ["pro"] : [], availableCheckoutIntervals: { starter: [], pro: configured ? ["monthly"] : [] }, transactions: transactions ? [{ kind: "refund", sourceId: "refund", status: "succeeded", amountCents: 1250, currency: "usd", description: "Usage credit", invoiceUrl: "https://example.invalid/invoice", occurredAt: "2026-09-04T12:00:00Z" }, { kind: "order", sourceId: "order", status: "partially_refunded", amountCents: 105_600, refundedAmountCents: 52_800, currency: "usd", description: "Pro annual", invoiceUrl: null, occurredAt: "2026-09-05T12:00:00Z" }] : [], ...extra };
  if (!billingFails) client.setQueryData(["billing", "business"], billing);
  // The pack checkout's reads, in turn when packReplies lists them, the last one repeating.
  let packReads = 0;
  const packReply = () => ({ status: packStatus, checkoutUrl: null, error: null, packStatus: packEnded, synced: packStatus === "paid" && !packEnded, closedForPlan: false, refusal: null, providerName: "Polar", ...packReplies[Math.min(packReads++, packReplies.length - 1)] });
  // A top-up checkout's read: paid with its top-up live, unless topUpEnded says its payment went back first.
  const topUpReply = () => ({ status: topUpCheckout, checkoutUrl: null, error: null, topUpStatus: topUpCheckout === "paid" ? topUpEnded ?? "active" : null, synced: topUpCheckout === "paid" && !topUpEnded, refusal: null, providerName: "Polar" });
  const fetchMock = vi.fn(async (url: string) => url.includes("/top-ups/checkout?") ? Response.json(topUpReply()) : url.includes("/packs/checkout?") ? Response.json(packReply()) : url.includes("/checkout?") ? checkoutFails ? Response.json({ error: "Provider unavailable" }, { status: 503 }) : Response.json({ synced }) : Response.json(billing));
  if (billingFails) fetchMock.mockResolvedValueOnce(Response.json({ error: "Unavailable" }, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><UpgradePlanDialogProvider onOpen={vi.fn()}><LivePlanSurface /></UpgradePlanDialogProvider></QueryClientProvider>);
  return fetchMock;
}
describe("original billing overview behavior", () => {
  it("treats null Enterprise allowances as custom", () => {
    setup({ plan: "enterprise" });
    expect(screen.getByText("billing.currentPlan.includedVoiceCustom")).toBeTruthy();
    expect(screen.getByText("billing.currentPlan.includedSmsCustom")).toBeTruthy();
    // Enterprise gets the deployment's cap of receptionists, which reads as custom too.
    expect(screen.getByText("billing.currentPlan.includedReceptionistsCustom")).toBeTruthy();
    expect(screen.queryByText(/Unlimited/)).toBeNull();
  });
  it("shows what the plan costs from the deployment's plan list, in its currency, and what it includes as the server enforces it", () => {
    const plans = builtInBillingPlanList();
    plans.currency = "cad";
    const pro = plans.plans.find(entry => entry.slug === "pro")!;
    pro.prices = [{ interval: "monthly", currency: "cad", amountCents: 12_000, monthlyAmountCents: 12_000, checkoutAvailable: true }, { interval: "annual", currency: "cad", amountCents: 115_200, monthlyAmountCents: 9_600, checkoutAvailable: true }];
    setup({ plan: "pro", interval: "annual", plans, limits: { ...builtInBillingPlanLimits.pro, voiceSecondsIncluded: 36_000, alertSmsSegmentsIncluded: 1, knowledgeStorageBytes: 2 * 1024 ** 3 } });
    expect(screen.getByText("CA$96")).toBeTruthy();
    expect(screen.getByText("billing.currentPlan.annualEffectiveSuffix")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedVoice", { count: 600 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedSms", { count: 1 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedOutbound", { count: 100 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedStorage", { amount: "2", unit: "GB" });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedReceptionists", { count: 5 });
    // Receptionists come right after the voice minutes.
    const lines = translate.mock.calls.map(([key]) => key).filter((key) => /^billing\.currentPlan\.included(Voice|Receptionists|Outbound)$/.test(key));
    expect(lines.slice(0, 3)).toEqual(["billing.currentPlan.includedVoice", "billing.currentPlan.includedReceptionists", "billing.currentPlan.includedOutbound"]);
  });
  it("shows a promo plan by its name and price with its own allowances", () => {
    const promoPlan: BillingPromoPlanView = { plan: "salons-plus", tier: "starter", names: { en: "Salons Plus" }, discount: null, currency: "usd", ends: null, endsWith: null, prices: [{ interval: "monthly", cents: 2_500, perMonth: 2_500 }] };
    setup({ plan: "starter", promoPlan, limits: { ...builtInBillingPlanLimits.starter, voiceSecondsIncluded: 18_000, knowledgeStorageBytes: 10 * 1024 ** 2, includedReceptionists: 3 } });
    expect(screen.getByText("Salons Plus")).toBeTruthy();
    expect(screen.getByText("$25")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedVoice", { count: 300 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedReceptionists", { count: 3 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedStorage", { amount: "10", unit: "MB" });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedSms", { count: 50 });
  });
  it("says when a promo plan ends and what the subscription becomes", () => {
    const promoPlan: BillingPromoPlanView = { plan: "salons-plus", tier: "starter", names: { en: "Salons Plus" }, discount: null, currency: "usd", ends: "2026-12-01T12:00:00.000Z", endsWith: "tier", prices: [{ interval: "monthly", cents: 2_500, perMonth: 2_500 }] };
    setup({ plan: "starter", promoPlan });
    expect(translate).toHaveBeenCalledWith("billing.promo.endsTier", { date: expect.stringContaining("2026"), tier: "billing.planLabels.starter" });
    cleanup();
    setup({ plan: "starter", promoPlan: { ...promoPlan, endsWith: "cancel" } });
    expect(translate).toHaveBeenCalledWith("billing.promo.endsCancel", expect.objectContaining({ date: expect.stringContaining("2026") }));
  });
  it("offers a retry after billing fails and recovers the plan", async () => {
    setup({ billingFails: true });
    expect(await screen.findByRole("alert")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "billing.actions.retry" }));
    expect(await screen.findByText("billing.planLabels.proCard")).toBeTruthy();
  });
  it("renders the free plan when the tenant has no billing account yet", () => {
    setup({ accountMissing: true, admin: false });
    expect(screen.getByText("billing.planLabels.freeCloudCard")).toBeTruthy();
    expect(screen.getByText("$0")).toBeTruthy();
    expect(screen.queryByText("billing.spendingCap.title")).toBeNull();
  });
  it("shows paid plan PAYG copy and hides empty transaction history", () => {
    setup();
    expect(screen.getByText("billing.currentPlan.paygMonthlySuffix")).toBeTruthy();
    expect(screen.queryByText("billing.transactions.title")).toBeNull();
    expect(screen.queryByText("billing.subscriptionStates.active")).toBeNull();
    expect(screen.queryByText("billing.usage.voiceTitle")).toBeNull();
  });
  it("shows refunds and the original invoice action", () => {
    setup({ transactions: true });
    expect(screen.getByText("−$12.50")).toBeTruthy();
    expect(screen.getByRole("link", { name: "billing.transactions.invoice" }).getAttribute("href")).toBe("https://example.invalid/invoice");
    expect(screen.getByRole("link", { name: "billing.transactions.invoice" }).getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "billing.transactions.invoice" }).getAttribute("rel")).toContain("noopener");
  });
  it("says when a plan ends unless it's resumed", () => {
    setup({ cancelsAt: "2026-12-01T12:00:00.000Z" });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.planEndsOn", { date: expect.stringContaining("2026") });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planChangesOn", expect.anything());
  });
  it("says what a plan changes to at the renewal, by its tier's name or its own", () => {
    setup({ nextChange: { plan: "starter", tier: "starter", names: null, interval: "annual", at: "2026-12-01T12:00:00.000Z" } });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.planChangesOn", { plan: "billing.planLabels.starter", date: expect.stringContaining("2026") });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planEndsOn", expect.anything());
  });
  it("opens the page where the bank confirms an upgrade's payment, as a checkout opens", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    setup({ paymentActionUrl: "https://invoice.stripe.com/i/in_1" });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.completePaymentHint");
    await userEvent.click(screen.getByRole("button", { name: "billing.actions.completePayment" }));
    expect(assign).toHaveBeenCalledWith("https://invoice.stripe.com/i/in_1");
  });
  it("cancels a Stripe plan at its renewal once confirmed, following the request until Stripe shows it", async () => {
    const billingFetch = setup({ provider: "stripe", planActions: true });
    // The billing summary as before; the change request and its status as Stripe made it.
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => url === "/api/billing/subscription" ? Response.json({ requestId: "change-1" }, { status: 202 }) : url.includes("/checkout?") ? Response.json({ status: "changed", synced: true, refusal: null }) : await billingFetch(url));
    vi.stubGlobal("fetch", fetchMock);
    await userEvent.click(screen.getByRole("button", { name: "billing.actions.cancelPlan" }));
    expect(translate).toHaveBeenCalledWith("billing.cancelDialog.description", { date: expect.any(String) });
    // The dialog's own button confirms.
    await userEvent.click(screen.getAllByRole("button", { name: "billing.actions.cancelPlan" }).at(-1)!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/billing/checkout?businessId=business&requestId=change-1"), expect.anything()));
    const [, posted] = fetchMock.mock.calls.find(([url]) => url === "/api/billing/subscription")!;
    expect(JSON.parse(String(posted!.body))).toEqual({ businessId: "business", action: "cancel" });
    await waitFor(() => expect(translate).toHaveBeenCalledWith("billing.toast.planCanceled"));
  });
  it("offers Resume while a Stripe plan ends and Keep my plan while a change waits, says overage comes on its own invoice, and offers neither on Polar", () => {
    setup({ provider: "stripe", planActions: true, cancelsAt: "2026-12-01T12:00:00.000Z" });
    expect(screen.getByRole("button", { name: "billing.actions.resume" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "billing.actions.cancelPlan" })).toBeNull();
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.overageNote");
    cleanup();
    setup({ provider: "stripe", planActions: true, nextChange: { plan: "starter", tier: "starter", names: null, interval: "monthly", at: "2026-12-01T12:00:00.000Z" } });
    expect(screen.getByRole("button", { name: "billing.actions.keepPlan" })).toBeTruthy();
    cleanup();
    setup({ cancelsAt: "2026-12-01T12:00:00.000Z" });
    expect(screen.queryByRole("button", { name: "billing.actions.resume" })).toBeNull();
    expect(screen.queryByRole("button", { name: "billing.actions.cancelPlan" })).toBeNull();
  });
  it("shows no payment to complete when none waits", () => {
    setup();
    expect(screen.queryByRole("button", { name: "billing.actions.completePayment" })).toBeNull();
  });
  it("names a waiting promo plan by its own name", () => {
    setup({ nextChange: { plan: "salons-half-off", tier: "starter", names: { en: "Salon offer" }, interval: "monthly", at: "2026-12-01T12:00:00.000Z" } });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.planChangesOn", { plan: "Salon offer", date: expect.stringContaining("2026") });
  });
  it("says the transactions come from the deployment's billing provider, Polar here", () => {
    setup({ transactions: true });
    expect(translate).toHaveBeenCalledWith("billing.transactions.description", { provider: "Polar" });
  });
  it("shows how much of a refunded order went back, in the active locale", () => {
    setup({ transactions: true });
    expect(screen.getByText("$1,056")).toBeTruthy();
    expect(screen.getAllByText("billing.transactions.refundedAmount")).toHaveLength(1);
    expect(translate).toHaveBeenCalledWith("billing.transactions.refundedAmount", { amount: "$528" });
  });
  it("names each transaction's status in the active language", () => {
    setup({ transactions: true });
    expect(translate).toHaveBeenCalledWith("billing.transactions.statusLabels.succeeded", { defaultValue: "succeeded" });
    expect(translate).toHaveBeenCalledWith("billing.transactions.statusLabels.partially_refunded", { defaultValue: "partially_refunded" });
    expect(screen.queryByText("partially_refunded")).toBeNull();
  });
  it("prices Free by the month after an annual plan lapses", () => {
    setup({ plan: "free_cloud", interval: "annual" });
    expect(screen.getByText("$0")).toBeTruthy();
    expect(screen.getByText("billing.currentPlan.monthlySuffix")).toBeTruthy();
    expect(screen.queryByText("billing.currentPlan.annualEffectiveSuffix")).toBeNull();
  });
  it("shows no price, rather than a custom one, once the plan list stops selling the subscription's price", () => {
    const plans = builtInBillingPlanList();
    plans.plans.find(entry => entry.slug === "starter")!.prices = [];
    setup({ plan: "starter", plans });
    expect(screen.getByText("billing.planLabels.starterCard")).toBeTruthy();
    expect(screen.queryByText("billing.currentPlan.customPricing")).toBeNull();
    expect(screen.queryByText("billing.currentPlan.monthlySuffix")).toBeNull();
  });
  it("says self-hosting has no limits or billing instead of a price and allowances", () => {
    setup({ plan: "self_host" });
    expect(screen.getByText("billing.currentPlan.selfHostNotice")).toBeTruthy();
    expect(screen.queryByText("$0")).toBeNull();
    expect(screen.queryByText("billing.currentPlan.includedTitle")).toBeNull();
  });
  it("does not offer upgrades without a configured checkout interval", () => {
    setup({ plan: "starter" });
    expect(screen.queryByRole("button", { name: "billing.actions.upgradeToPro" })).toBeNull();
  });
  it("offers configured upgrades to administrators", () => {
    setup({ plan: "starter", configured: true });
    expect(screen.getByRole("button", { name: "billing.actions.upgradeToPro" })).toBeTruthy();
  });
  it("keeps billing management read-only for members", () => {
    setup({ admin: false, configured: true });
    expect(screen.queryByRole("button", { name: "billing.actions.manageSubscription" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it.each([false, true])("cleans checkout return parameters only after durable synchronization: %s", async synced => {
    route.search = new URLSearchParams("checkout=success&requestId=returned");
    const fetchMock = setup({ synced });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/billing/checkout?businessId=business&requestId=returned", expect.objectContaining({ credentials: "include" })));
    if (synced) await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    else expect(route.router.replace).not.toHaveBeenCalled();
    expect(screen.queryByText("billing.toast.checkoutSuccess")).toBeNull();
  });
  it("preserves the checkout return request when provider synchronization fails", async () => {
    route.search = new URLSearchParams("checkout=success&requestId=returned");
    const fetchMock = setup({ checkoutFails: true });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/billing/checkout?businessId=business&requestId=returned", expect.objectContaining({ credentials: "include" })));
    await waitFor(() => expect(clients.at(-1)?.getQueryState(["billing-checkout-return", "business", "returned"])?.status).toBe("error"));
    expect(route.router.replace).not.toHaveBeenCalled();
    expect(route.search.get("requestId")).toBe("returned");
    expect(screen.queryByText("billing.toast.checkoutSuccess")).toBeNull();
  });
  it("lists the plan's replies to texts where the deployment answers them, and none where it doesn't or the plan includes none", () => {
    setup({ plan: "pro", extra: { textRepliesEnabled: true } });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedAiSms", { count: 500 });
    // They follow the alert texts.
    const lines = translate.mock.calls.map(([key]) => key).filter((key) => /^billing\.currentPlan\.included(Sms|AiSms|Storage)$/.test(key));
    expect(lines.slice(0, 3)).toEqual(["billing.currentPlan.includedSms", "billing.currentPlan.includedAiSms", "billing.currentPlan.includedStorage"]);
    cleanup(); translate.mockClear();
    setup({ plan: "pro" });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.includedAiSms", expect.anything());
    cleanup(); translate.mockClear();
    setup({ plan: "free_cloud", extra: { textRepliesEnabled: true } });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.includedAiSms", expect.anything());
    cleanup(); translate.mockClear();
    setup({ plan: "enterprise", extra: { textRepliesEnabled: true } });
    expect(screen.getByText("billing.currentPlan.includedAiSmsCustom")).toBeTruthy();
  });
});

describe("a business on prepaid packs", () => {
  const allowance = (total: number, used: number) => ({ total, used, left: total - used });
  const packUsage = { secondsTotal: 30_000, secondsUsed: 6_000, secondsLeft: 24_030, alertSmsSegments: allowance(300, 12), outboundCallAttempts: allowance(120, 3), chatAiUnits: allowance(300, 40), nextEndsAt: "2027-01-30T00:00:00.000Z", lastEndsAt: "2027-03-30T00:00:00.000Z" };
  const usageStatus = (pack: Record<string, unknown> | null) => ({ usageComplete: true, voiceBlocked: false, alertSmsBlocked: false, outboundCallAttemptsBlocked: false, overageSpendingCapReached: false, overageSpendCents: 0, overageSpendingCapCents: null, pack });
  const offer = { code: "pack-500-180", names: { en: "500 minutes" }, minutes: 500, voiceSeconds: 30_000, days: 180, amountCents: 9_900, currency: "cad", smsSegments: 300, outboundCalls: 120, chatUnits: 300, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable: true };
  const held = (patch: Record<string, unknown> = {}) => ({ id: "held", code: "pack-500-180", names: { en: "500 minutes, 180 days" }, status: "active", days: 180, amountCents: 9_900, currency: "cad", secondsTotal: 30_000, secondsLeft: 24_030, paidAt: "2026-10-01T00:00:00.000Z", endsAt: "2027-03-30T00:00:00.000Z", ...patch });

  it("has its one pack as its plan: the pack's name, its price for its length, when it ends, and what it includes for that length", () => {
    setup({ plan: "prepaid", cancelsAt: "2026-12-01T12:00:00.000Z", nextChange: { plan: "starter", tier: "starter", names: null, interval: "monthly", at: "2026-12-01T12:00:00.000Z" }, extra: { usageStatus: usageStatus(packUsage), packs: [held()] } });
    expect(screen.getByText("500 minutes, 180 days")).toBeTruthy();
    expect(screen.queryByText("billing.planLabels.prepaidCard")).toBeNull();
    expect(screen.getByText("CA$99")).toBeTruthy();
    // Its price is followed by its length, as a plan's is by its month.
    expect(screen.getByText("common:planDisplay.perDays")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("common:planDisplay.perDays", { count: 180, amount: "180" });
    // It ends as a plan that ends does, rather than with the subscription it replaced.
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.planEndsOn", { date: expect.stringContaining("2027") });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planEndsOn", { date: expect.stringContaining("2026") });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planChangesOn", expect.anything());
    expect(screen.queryByText("billing.currentPlan.paygMonthlySuffix")).toBeNull();
    // What it includes for its whole length, as a plan's are for its month.
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedVoice", { count: 500 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedSms", { count: 300 });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedOutbound", { count: 120 });
    expect(screen.queryByText("billing.currentPlan.includedVoiceCustom")).toBeNull();
    expect(screen.queryByText("billing.currentPlan.includedSmsCustom")).toBeNull();
    // The pack is the plan, so it isn't listed again.
    expect(screen.queryByText("billing.packs.heldTitle")).toBeNull();
  });

  it("lists what its packs give of replies to texts for their whole length, where the deployment answers texts", () => {
    setup({ plan: "prepaid", extra: { textRepliesEnabled: true, usageStatus: usageStatus({ ...packUsage, aiSmsSegments: allowance(1_000, 4) }), packs: [held()] } });
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.includedAiSms", { count: 1_000 });
    cleanup(); translate.mockClear();
    // Packs that give none list none.
    setup({ plan: "prepaid", extra: { textRepliesEnabled: true, usageStatus: usageStatus({ ...packUsage, aiSmsSegments: allowance(0, 0) }), packs: [held()] } });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.includedAiSms", expect.anything());
  });

  it("shows several packs as Prepaid until the last of them ends, each listed under it", () => {
    setup({ plan: "prepaid", extra: { usageStatus: usageStatus(packUsage), packs: [held({ id: "first", names: { en: "First pack" }, endsAt: "2027-01-30T00:00:00.000Z" }), held({ id: "second", names: { en: "Second pack" } })] } });
    expect(screen.getByText("billing.planLabels.prepaidCard")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("billing.currentPlan.planEndsOn", { date: expect.stringContaining("Mar") });
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planEndsOn", { date: expect.stringContaining("Jan") });
    expect(screen.getByText("billing.packs.heldTitle")).toBeTruthy();
    expect(screen.getByText("First pack")).toBeTruthy();
    expect(screen.getByText("Second pack")).toBeTruthy();
  });

  it("says its plan has no end date when one of its packs never ends", () => {
    setup({ plan: "prepaid", extra: { usageStatus: usageStatus({ ...packUsage, lastEndsAt: null }), packs: [held({ days: null, endsAt: null })] } });
    expect(screen.getByText("billing.currentPlan.planNeverEnds")).toBeTruthy();
    expect(screen.getByText("common:planDisplay.paidOnce")).toBeTruthy();
    expect(translate).not.toHaveBeenCalledWith("billing.currentPlan.planEndsOn", expect.anything());
  });

  it("is offered Starter and Pro", () => {
    setup({ plan: "prepaid", configured: true, extra: { usageStatus: usageStatus(packUsage), packs: [held()] } });
    expect(screen.getByRole("button", { name: "billing.actions.upgradeToPro" })).toBeTruthy();
  });

  it("can enter a promo code, whose plan it is warned ends its packs and the minutes left on them", async () => {
    const fetchMock = setup({ plan: "prepaid", extra: { usageStatus: usageStatus(packUsage), packs: [held({ id: "live" }), held({ id: "disputed", status: "frozen", secondsLeft: 6_000 })] } });
    const view: BillingCodeView = { code: "SALONS-2026", plan: "salons-half-off", tier: "starter", names: { en: "Salons half off" }, discount: null, currency: "cad", current: false, prices: [{ interval: "monthly", cents: 2900, discountedCents: 2900, checkoutAvailable: true }], included: { voiceSeconds: 18_000, alertSmsSegments: 50, outboundCallAttempts: 20, chatAiUnits: 50, aiSmsSegments: 150, knowledgeStorageBytes: 10 * 1024 ** 2, businessNumbers: 1, receptionists: 1 }, moreThanTier: [] };
    fetchMock.mockImplementation(async (url: string) => url.startsWith("/api/billing/promo?") ? Response.json(view) : Response.json({}));
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.link" }));
    await userEvent.type(screen.getByLabelText("billing.promo.label"), "salons-2026");
    await userEvent.click(screen.getByRole("button", { name: "billing.promo.apply" }));
    // A subscription ends every pack held, a frozen one too: 30,030 seconds are 500 whole minutes.
    expect(await screen.findByText("billing.upgradeDialog.endsPacks")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("billing.upgradeDialog.endsPacks", { count: 500, minutes: "500" });
    // Buying the code's plan from a pack starts a subscription, as from Free.
    expect(screen.getByRole("button", { name: "billing.promo.subscribe.monthly" })).toBeTruthy();
  });

  it("buys another pack from the Upgrade plan dialog, as a plan is bought, with no picker of its own", () => {
    setup({ plan: "prepaid", extra: { usageStatus: usageStatus(packUsage), packOffers: [offer], packs: [held()], packCheckout: { refusal: null, endsSubscription: null } } });
    expect(screen.getByRole("button", { name: "billing.actions.upgradePlan" })).toBeTruthy();
    expect(screen.queryByText("billing.packs.title")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("prepaid packs on the plan page", () => {
  it("shows nothing about packs when none is on sale or held, as before packs", () => {
    const fetchMock = setup({ plan: "starter", configured: true });
    expect(screen.queryByText("billing.packs.title")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/packs/"))).toBe(false);
  });

  it("never sells packs on Enterprise", () => {
    setup({ plan: "enterprise", extra: { packOffers: [{ code: "pack-500-180", names: { en: "500 minutes" }, minutes: 500, voiceSeconds: 30_000, days: 180, amountCents: 9_900, currency: "cad", smsSegments: 50, outboundCalls: 20, chatUnits: 50, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable: false }], packCheckout: { refusal: "pack_not_sold_on_plan", endsSubscription: null } } });
    expect(screen.queryByText("billing.packs.title")).toBeNull();
    expect(screen.queryByRole("button", { name: "billing.actions.upgradePlan" })).toBeNull();
  });

  it("offers Upgrade plan on Free where only packs are on sale, Upgrade to Pro where a plan is too, and nothing where no pack can be bought now", () => {
    const pack = (checkoutAvailable: boolean) => ({ code: "listing_1_180", names: { en: "1 listing" }, minutes: 250, voiceSeconds: 15_000, days: 180, amountCents: 9_900, currency: "cad", smsSegments: 300, outboundCalls: 120, chatUnits: 300, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable });
    setup({ plan: "free_cloud", extra: { packOffers: [pack(true)], packCheckout: { refusal: null, endsSubscription: null } } });
    expect(screen.getByRole("button", { name: "billing.actions.upgradePlan" })).toBeTruthy();
    cleanup();
    setup({ plan: "free_cloud", configured: true, extra: { packOffers: [pack(true)], packCheckout: { refusal: null, endsSubscription: null } } });
    expect(screen.getByRole("button", { name: "billing.actions.upgradeToPro" })).toBeTruthy();
    cleanup();
    setup({ plan: "free_cloud", extra: { packOffers: [pack(false)], packCheckout: { refusal: null, endsSubscription: null } } });
    expect(screen.queryByRole("button", { name: "billing.actions.upgradePlan" })).toBeNull();
  });

  it("lists a pack a dispute froze beside Free", () => {
    setup({ plan: "free_cloud", extra: { packs: [{ id: "frozen", code: "pack-500-180", names: { en: "500 minutes" }, status: "frozen", days: 180, amountCents: 9_900, currency: "cad", secondsTotal: 30_000, secondsLeft: 30_000, paidAt: "2026-10-01T00:00:00.000Z", endsAt: "2027-03-30T00:00:00.000Z" }] } });
    expect(screen.getByText("billing.packs.heldTitle")).toBeTruthy();
    expect(screen.getByText("billing.packs.frozen")).toBeTruthy();
  });

  it("waits for a pack's payment when the provider sends the person back, then shows the pack and cleans the address", async () => {
    route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
    const fetchMock = setup({ plan: "free_cloud" });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    expect(fetchMock).toHaveBeenCalledWith("/api/billing/packs/checkout?checkoutId=pc-1&businessId=business", expect.objectContaining({ credentials: "include" }));
    expect(translate).toHaveBeenCalledWith("billing.packs.toast.added");
    // It never asks the plan checkout about a pack's checkout.
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/billing/checkout?"))).toBe(false);
    expect(route.router.replace).toHaveBeenCalledOnce();
  });

  it("says a pack's payment failed", async () => {
    route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
    setup({ plan: "free_cloud", packStatus: "failed" });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    expect(translate).toHaveBeenCalledWith("billing.packs.toast.failed");
    expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.added");
  });

  it.each([["replaced", "billing.packs.toast.gaveWay"], ["refunded", "billing.packs.toast.refundedFirst"]] as const)("says a paid pack that ended as it arrived (%s) wasn't added", async (packEnded, key) => {
    route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
    setup({ plan: "starter", packEnded });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    expect(translate).toHaveBeenCalledWith(key);
    expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.added");
  });

  describe("back from a pack's page that a plan's start closed", () => {
    const closed = { status: "expired", error: "A plan started for this business, so this pack's checkout closed.", closedForPlan: true, packStatus: null, synced: false };
    const packReadsOf = (fetchMock: ReturnType<typeof setup>) => fetchMock.mock.calls.filter(([url]) => String(url).includes("/packs/checkout?")).length;

    it("keeps waiting, since the page still took the payment, and says the pack gave way once it arrives", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
        const fetchMock = setup({ plan: "starter", packReplies: [closed, closed, { status: "paid", error: null, closedForPlan: false, packStatus: "replaced", synced: false }] });
        await waitFor(() => expect(packReadsOf(fetchMock)).toBeGreaterThan(0));
        expect(route.router.replace).not.toHaveBeenCalled();
        await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
        await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
        expect(packReadsOf(fetchMock)).toBe(3);
        expect(translate).toHaveBeenCalledWith("billing.packs.toast.gaveWay");
        expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.processing");
        expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.added");
      } finally {
        vi.useRealTimers();
      }
    });

    it("says the pack gave way when the payment hasn't arrived by the end of the wait, rather than that it is coming", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
        const fetchMock = setup({ plan: "starter", packReplies: [closed] });
        await waitFor(() => expect(packReadsOf(fetchMock)).toBeGreaterThan(0));
        await act(async () => { await vi.advanceTimersByTimeAsync(PLAN_CHANGE_SYNC_MS); });
        await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
        expect(translate).toHaveBeenCalledWith("billing.packs.toast.gaveWay");
        expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.processing");
        // It stops reading once the wait is over.
        const reads = packReadsOf(fetchMock);
        await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
        expect(packReadsOf(fetchMock)).toBe(reads);
      } finally {
        vi.useRealTimers();
      }
    });

    it("still reads a page that expired on its own as processing, at once", async () => {
      route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
      setup({ plan: "free_cloud", packReplies: [{ status: "expired", error: "This payment page expired.", closedForPlan: false, packStatus: null, synced: false }] });
      await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
      expect(translate).toHaveBeenCalledWith("billing.packs.toast.processing");
      expect(translate).not.toHaveBeenCalledWith("billing.packs.toast.gaveWay");
    });
  });

  it("stops waiting for a payment that settles later and says it is processing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
      const fetchMock = setup({ plan: "free_cloud", packStatus: "ready" });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/billing/packs/checkout?checkoutId=pc-1&businessId=business", expect.anything()));
      expect(route.router.replace).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(PLAN_CHANGE_SYNC_MS); });
      await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
      expect(translate).toHaveBeenCalledWith("billing.packs.toast.processing");
      const polls = fetchMock.mock.calls.filter(([url]) => String(url).includes("/packs/checkout?")).length;
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/packs/checkout?")).length).toBe(polls);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("top-ups on the plan page", () => {
  const none = { voiceSeconds: 0, alertSmsSegments: 0, outboundCallAttempts: 0, chatAiUnits: 0 };
  const topUp = (fields: Partial<BillingTopUpHolding>): BillingTopUpHolding => ({ id: "top-up", source: "grant", code: null, note: null, offer: null, names: null, amountCents: 0, refundedCents: 0, currency: null, gives: none, used: none, status: "active", startsAt: "2026-11-01T00:00:00Z", endsAt: null, createdAt: "2026-11-01T00:00:00Z", revokedAt: null, ...fields });
  const held = [
    topUp({ id: "spring", note: "Spring promotion", gives: { ...none, voiceSeconds: 3_600, outboundCallAttempts: 10 }, used: { ...none, voiceSeconds: 900 }, endsAt: "2026-12-31T00:00:00Z" }),
    topUp({ id: "code", source: "code", code: "SPRING-HOURS", status: "scheduled", gives: { ...none, alertSmsSegments: 50 }, startsAt: "2027-01-01T12:00:00Z" }),
    topUp({ id: "ended", note: "Last year's promotion", status: "expired", gives: { ...none, voiceSeconds: 600 }, endsAt: "2026-01-01T00:00:00Z" }),
  ];

  it("lists those that count now or will under the plan, with what each has left, and none that ended", () => {
    setup({ plan: "starter", extra: { topUps: held } });
    expect(screen.getByText("billing.topUps.title")).toBeTruthy();
    expect(screen.getByText("billing.topUps.description")).toBeTruthy();
    expect(screen.getByText("Spring promotion")).toBeTruthy();
    // 45 of its 60 minutes and all 10 transfers left; a code's top-up named by its code, and when it starts.
    expect(translate).toHaveBeenCalledWith("billing.topUps.left", { left: "45", total: "60" });
    expect(translate).toHaveBeenCalledWith("billing.topUps.left", { left: "10", total: "10" });
    expect(translate).toHaveBeenCalledWith("billing.topUps.fromCode", { code: "SPRING-HOURS" });
    expect(translate).toHaveBeenCalledWith("billing.topUps.startsOn", { date: "Jan 1, 2027" });
    expect(screen.queryByText("Last year's promotion")).toBeNull();
  });

  it("says nothing draws on them on Enterprise, and shows none on a self-hosted deployment or without any", () => {
    setup({ plan: "enterprise", extra: { topUps: held } });
    expect(screen.getByText("billing.topUps.notCounted")).toBeTruthy();
    cleanup();
    setup({ plan: "self_host", extra: { topUps: held } });
    expect(screen.queryByText("billing.topUps.title")).toBeNull();
    cleanup();
    setup({ plan: "starter" });
    expect(screen.queryByText("billing.topUps.title")).toBeNull();
  });

  it("names a bought top-up by its name on sale, and says when a dispute holds one", () => {
    setup({ plan: "free_cloud", extra: { topUps: [
      topUp({ id: "bought", source: "purchase", offer: "topup_100_90", names: { en: "100 extra minutes" }, amountCents: 2_500, currency: "cad", gives: { ...none, voiceSeconds: 6_000 }, endsAt: "2027-02-24T00:00:00Z" }),
      topUp({ id: "held", source: "purchase", offer: "topup_retired", status: "frozen", amountCents: 2_500, currency: "cad", gives: { ...none, voiceSeconds: 6_000 }, endsAt: "2027-02-24T00:00:00Z" }),
    ] } });
    expect(screen.getByText("100 extra minutes")).toBeTruthy();
    // Without its names, a purchase is said as bought.
    expect(screen.getByText("billing.topUps.bought")).toBeTruthy();
    expect(screen.getByText("billing.topUps.frozen")).toBeTruthy();
  });
});

describe("top-ups on sale on the plan page", () => {
  const offer = { code: "topup_100_90", names: { en: "100 extra minutes" }, gives: { voiceSeconds: 6_000, alertSmsSegments: 0, outboundCallAttempts: 0, chatAiUnits: 0 }, days: 90, amountCents: 2_500, currency: "cad", checkoutAvailable: true };

  it("sells each top-up the business may buy with its price, what it adds and how long it lasts, and starts its checkout", async () => {
    const fetchMock = setup({ plan: "free_cloud", extra: { topUpOffers: [offer, { ...offer, code: "topup_unsold", names: { en: "Unsold" }, checkoutAvailable: false }] } });
    expect(screen.getByText("billing.topUps.buy.title")).toBeTruthy();
    const card = screen.getByRole("region", { name: "100 extra minutes" });
    expect(card.textContent).toContain("CA$25");
    expect(translate).toHaveBeenCalledWith("billing.topUps.buy.lasts", { count: 90 });
    // One the provider doesn't sell here shows no button.
    expect(screen.queryByRole("region", { name: "Unsold" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "billing.topUps.buy.buy" }));
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit | undefined]>;
    await waitFor(() => expect(calls.some(([url, init]) => url === "/api/billing/top-ups/checkout" && init?.method === "POST")).toBe(true));
    const [, init] = calls.find(([url, request]) => url === "/api/billing/top-ups/checkout" && request?.method === "POST")!;
    expect(JSON.parse(String(init!.body))).toEqual({ businessId: "business", topUp: "topup_100_90" });
  });

  it("shows the top-ups on sale once when the screen draws again beside the promo code field", async () => {
    const errors = vi.spyOn(console, "error");
    setup({ plan: "free_cloud", extra: { topUpOffers: [offer] } });
    expect(screen.getByText("billing.promo.link")).toBeTruthy();
    expect(screen.getAllByText("billing.topUps.buy.title")).toHaveLength(1);
    // Fresh billing data draws the screen again. The top-ups and the promo code field once shared a key, so each new
    // drawing left the old top-ups in the page and added another below them.
    const client = clients.at(-1)!;
    for (let drawing = 0; drawing < 2; drawing += 1) {
      await act(async () => {
        client.setQueryData(["billing", "business"], (data: Record<string, unknown>) => ({ ...data, drawing }));
        // React Query tells the screen on a timer.
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(screen.getAllByText("billing.topUps.buy.title")).toHaveLength(1);
    expect(screen.getAllByRole("region", { name: "100 extra minutes" })).toHaveLength(1);
    expect(errors.mock.calls.some(([message]) => String(message).includes("two children with the same key"))).toBe(false);
  });

  it("shows nothing to buy when no top-up can be bought now", () => {
    setup({ plan: "starter", extra: { topUpOffers: [{ ...offer, checkoutAvailable: false }] } });
    expect(screen.queryByText("billing.topUps.buy.title")).toBeNull();
  });

  it("waits for a top-up's payment when the provider sends the person back, then says it was added and cleans the address", async () => {
    route.search = new URLSearchParams("topUp=success&packCheckoutId=tc-1");
    const fetchMock = setup({ plan: "free_cloud" });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    expect(fetchMock).toHaveBeenCalledWith("/api/billing/top-ups/checkout?checkoutId=tc-1&businessId=business", expect.objectContaining({ credentials: "include" }));
    expect(translate).toHaveBeenCalledWith("billing.topUps.buy.toast.added");
    // A top-up's return is never read as a pack's.
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/packs/checkout?"))).toBe(false);
    expect(route.router.replace).toHaveBeenCalledOnce();
  });

  it.each([
    [{ topUpCheckout: "failed" }, "billing.topUps.buy.toast.failed"],
    [{ topUpEnded: "refunded" as const }, "billing.topUps.buy.toast.refundedFirst"],
  ])("says what came of a top-up's payment (%o)", async (reply, key) => {
    route.search = new URLSearchParams("topUp=success&packCheckoutId=tc-1");
    setup({ plan: "free_cloud", ...reply });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/settings/plan"));
    expect(translate).toHaveBeenCalledWith(key);
    expect(translate).not.toHaveBeenCalledWith("billing.topUps.buy.toast.added");
  });
});
