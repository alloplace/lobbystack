// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingPlanSurface } from "./onboarding-plan-surface";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";
import { builtInBillingPlanList, perMonthCents, type BillingPlanList } from "@lobbystack/shared";

const route = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, search: new URLSearchParams() }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("next/navigation", () => ({ useRouter: () => route.router, useSearchParams: () => route.search }));
const translate = vi.hoisted(() => vi.fn((key: string, _options?: Record<string, unknown>) => key));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: translate }) }));
vi.mock("./onboarding-plan-comparison", () => ({ OnboardingPlanComparison: () => null }));
const clients: QueryClient[] = [];
let store: Record<string, string> = {};
// The stage the business is stored on, which the businesses list says: the plan step, unless a test names another.
let storedStage: string | undefined = "plan";
// The step the server answers a move with: the one asked for, unless a test names another, as the server
// does for the number step on a plan without a number to pick.
let serverStep: string | null = null;
const business = () => ({ businessId: "business", active: true, ...(storedStage ? { onboardingStage: storedStage } : {}) });
const moved = (init?: RequestInit) => Response.json({ ok: true, stage: serverStep ?? (JSON.parse(String(init?.body)) as { to: string }).to });
const stageMoves = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.filter(([url]) => String(url).includes("/api/onboarding/stage?")).map(([, init]) => (init as RequestInit | undefined)?.body);
beforeEach(() => {
  route.search = new URLSearchParams();
  storedStage = "plan";
  serverStep = null;
  telemetryRef.current = createRecordedBrowserTelemetry();
  store = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
  });
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });
function setup(synced: boolean | "error" = false, monthlyOnly = false, effectivePlan = "free_cloud", plans: BillingPlanList = builtInBillingPlanList(), extra: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
  client.setQueryData(["businesses"], { businesses: [business()] });
  client.setQueryData(["billing", "business"], { checkoutAvailable: true, effectivePlan, availableCheckoutPlans: ["pro"], availableCheckoutIntervals: { starter: [], pro: monthlyOnly ? ["monthly"] : ["monthly", "annual"] }, plans, ...extra });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/onboarding/stage?")) return moved(init);
    if (url === "/api/billing/checkout" && init?.method === "POST") return Response.json({ requestId: "new-checkout" });
    if (url.includes("requestId=new-checkout")) return Response.json({ status: "error", checkoutUrl: null, error: "Checkout failed" });
    if (url.includes("requestId=returned-checkout")) return synced === "error" ? Response.json({ error: "Not synchronized" }, { status: 503 }) : Response.json({ synced, target: "pro" });
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<StrictMode><QueryClientProvider client={client}><OnboardingPlanSurface /></QueryClientProvider></StrictMode>);
  return fetchMock;
}
describe("original onboarding plan behavior with asynchronous checkout", () => {
  it("reconciles a paid return once under StrictMode before advancing onboarding to the website step", async () => {
    route.search = new URLSearchParams("checkout=success&requestId=returned-checkout");
    const fetchMock = setup(true);
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
    expect(route.router.replace).not.toHaveBeenCalledWith("/onboarding/number");
  });
  it("records plan_checkout_completed once when a paid return synchronizes", async () => {
    route.search = new URLSearchParams("checkout=success&requestId=returned-checkout");
    setup(true);
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_completed", { businessId: "business", plan: "pro" });
    expect(telemetryRef.current!.events.filter(event => event.name === "web.onboarding.plan_checkout_completed")).toHaveLength(1);
  });
  it("does not report the same checkout again when the return page is reopened", async () => {
    route.search = new URLSearchParams("checkout=success&requestId=returned-checkout");
    setup(true);
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    cleanup();
    // A reload of the return URL: the endpoint still answers synced, and a
    // fresh mount has a fresh ref. The business is on the website step by now.
    route.router.replace.mockClear();
    storedStage = "website";
    setup(true);
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(telemetryRef.current!.events.filter(event => event.name === "web.onboarding.plan_checkout_completed")).toHaveLength(1);
  });
  it.each([false, "error"] as const)("keeps return parameters and stays put while synchronization is %s", async synced => {
    route.search = new URLSearchParams("checkout=success&requestId=returned-checkout");
    const fetchMock = setup(synced);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(route.router.replace).not.toHaveBeenCalled();
    expect(route.search.get("requestId")).toBe("returned-checkout");
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/api/onboarding/stage?"))).toBe(false);
  });
  it.each(["annual", "monthly"])("starts Pro checkout with the selected %s interval and allows retry after provider failure", async interval => {
    const fetchMock = setup();
    if (interval === "monthly") await userEvent.click(screen.getByRole("tab", { name: "plan.billingInterval.monthly" }));
    const button = screen.getByRole("button", { name: `plan.tiers.pro.cta.${interval}` });
    await userEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/billing/checkout", expect.objectContaining({ body: JSON.stringify({ businessId: "business", target: "pro", billingInterval: interval }) })));
    telemetryRef.current!.expectEvent("web.onboarding.plan_selected", { businessId: "business", plan: "pro" });
    telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_started", { businessId: "business", plan: "pro" });
    expect(await screen.findByText("plan.continueFailed")).toBeTruthy();
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  });
  it("asks for a billing email when Polar has theirs for another business, and starts the checkout again with it", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    setup();
    const posted: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted.push(JSON.parse(String(init.body))); return Response.json({ requestId: `checkout-${posted.length}` }); }
      return posted.length === 1
        ? Response.json({ status: "error", checkoutUrl: null, error: "Polar already has a customer with this email for another business.", refusal: "billing_email_taken" })
        : Response.json({ status: "ready", checkoutUrl: "https://checkout.example/session", error: null, refusal: null });
    }));
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.pro.cta.annual" }));
    expect(await screen.findByText("billing.toast.planChangeRefused.billing_email_taken")).toBeTruthy();
    expect(screen.queryByText("plan.continueFailed")).toBeNull();
    await userEvent.type(screen.getByLabelText("billing.billingEmail.label"), "billing@example.com");
    await userEvent.click(screen.getByRole("button", { name: "billing.billingEmail.submit" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.example/session"));
    expect(posted).toEqual([{ businessId: "business", target: "pro", billingInterval: "annual" }, { businessId: "business", target: "pro", billingInterval: "annual", billingEmail: "billing@example.com" }]);
  });
  it("lets them pick again when the back button restores the page from cache", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    setup();
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ requestId: "new-checkout" })
      : Response.json({ status: "ready", checkoutUrl: "https://checkout.example/session", error: null })));
    const button = screen.getByRole("button", { name: "plan.tiers.pro.cta.annual" });
    await userEvent.click(button);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.example/session"));
    expect(button.hasAttribute("disabled")).toBe(true);
    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    act(() => { window.dispatchEvent(restored); });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }).hasAttribute("disabled")).toBe(false);
    expect(assign).toHaveBeenCalledTimes(1);
  });
  it("records plan_selected when the free plan is chosen, and goes on to the website step", async () => {
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    telemetryRef.current!.expectEvent("web.onboarding.plan_selected", { businessId: "business", plan: "free_cloud" });
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
    expect(route.router.push).not.toHaveBeenCalledWith("/onboarding/attribution");
  });
  it("lets a business that already has a plan, such as a managed one, go on to the website step", async () => {
    const fetchMock = setup(false, false, "enterprise");
    expect(screen.queryByRole("button", { name: "plan.tiers.free_cloud.cta" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "plan.continue" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/billing/checkout")).toBe(false);
  });
  it.each(["free_cloud", "self_host"])("shows the plans to a business whose plan is %s", async effectivePlan => {
    setup(false, false, effectivePlan);
    expect(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "plan.continue" })).toBeNull();
  });
  it("prices the cards from the plan list in its currency", async () => {
    const plans = builtInBillingPlanList();
    plans.currency = "cad";
    const starter = plans.plans.find((plan) => plan.slug === "starter")!;
    starter.included.voiceSeconds = 12_000;
    starter.included.receptionists = 2;
    starter.overageRates.voiceMinuteCents = 25;
    starter.prices = [{ interval: "monthly", currency: "cad", amountCents: 3500, monthlyAmountCents: 3500, checkoutAvailable: true }, { interval: "annual", currency: "cad", amountCents: 31_500, monthlyAmountCents: 2600, checkoutAvailable: true }];
    setup(false, false, "free_cloud", plans);
    // CA$315 a year comes to CA$26.25 a month, which the plan list rounds to whole dollars.
    expect(screen.getByText("CA$26")).toBeTruthy();
    expect(screen.getByText("CA$0")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("plan.tiers.starter.highlights.voiceMinutes", { count: 200, rate: "CA$0.25" });
    expect(translate).toHaveBeenCalledWith("plan.tiers.starter.description.annual", { minutes: 200 });
    // Each card says how many receptionists its plan includes; Enterprise's are custom.
    expect(translate).toHaveBeenCalledWith("plan.tiers.free_cloud.highlights.receptionists", { count: 1 });
    expect(translate).toHaveBeenCalledWith("plan.tiers.starter.highlights.receptionists", { count: 2 });
    expect(translate).toHaveBeenCalledWith("plan.tiers.pro.highlights.receptionists", { count: 5 });
    expect(translate).toHaveBeenCalledWith("plan.tiers.enterprise.highlights.customReceptionists", {});
    // Starter saves 25% a year and Pro 20%, so the badge promises the smaller.
    expect(translate).toHaveBeenCalledWith("plan.billingInterval.save", { percent: 20 });
    await userEvent.click(screen.getByRole("tab", { name: "plan.billingInterval.monthly" }));
    expect(screen.getByText("CA$35")).toBeTruthy();
  });
  it("says the months a year leaves free when every plan's year costs whole months", () => {
    const plans = builtInBillingPlanList();
    plans.currency = "cad";
    for (const [slug, monthly] of [["starter", 3700], ["pro", 8700]] as const) {
      plans.plans.find((plan) => plan.slug === slug)!.prices = [{ interval: "monthly", currency: "cad", amountCents: monthly, monthlyAmountCents: monthly, checkoutAvailable: true }, { interval: "annual", currency: "cad", amountCents: monthly * 10, monthlyAmountCents: perMonthCents("annual", monthly * 10), checkoutAvailable: true }];
    }
    setup(false, false, "free_cloud", plans);
    expect(translate).toHaveBeenCalledWith("plan.billingInterval.freeMonths", { count: 2 });
    expect(screen.getByText("plan.billingInterval.freeMonths")).toBeTruthy();
    expect(translate.mock.calls.some(([key]) => key === "plan.billingInterval.save")).toBe(false);
    expect(screen.getByText("CA$31")).toBeTruthy();
    expect(screen.getByText("CA$73")).toBeTruthy();
  });
  it("promises no annual saving when no plan sells a year", () => {
    const plans = builtInBillingPlanList();
    for (const plan of plans.plans) plan.prices = plan.prices.filter((price) => price.interval === "monthly");
    setup(false, false, "free_cloud", plans);
    expect(translate.mock.calls.some(([key]) => key === "plan.billingInterval.save")).toBe(false);
  });
  it("waits for the plans, and offers a retry and Free when they don't load", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [business()] });
    let fail = true;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/billing?")) return fail ? Response.json({ error: "Billing is unavailable" }, { status: 500 }) : Response.json({ checkoutAvailable: true, effectivePlan: "free_cloud", availableCheckoutPlans: ["pro"], availableCheckoutIntervals: { starter: [], pro: ["monthly"] }, plans: builtInBillingPlanList() });
      if (url.includes("/api/onboarding/stage?")) return moved(init);
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingPlanSurface /></QueryClientProvider>);
    expect(screen.queryByRole("button", { name: "plan.tiers.pro.cta.annual" })).toBeNull();
    expect(await screen.findByText("plan.loadFailed")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/onboarding/stage?businessId=business", expect.objectContaining({ body: JSON.stringify({ to: "website" }) })));
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "plan.retry" }));
    expect(await screen.findByRole("button", { name: "plan.tiers.pro.cta.monthly" })).toBeTruthy();
  });
  it("offers only a retry, and no Free, when the plans don't load where the brand offers no Free", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [business()] });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/billing?")) return Response.json({ error: "Billing is unavailable" }, { status: 500 });
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingPlanSurface freeOffered={false} /></QueryClientProvider>);
    expect(await screen.findByText("plan.loadFailed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "plan.retry" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "plan.tiers.free_cloud.cta" })).toBeNull();
    expect(stageMoves(fetchMock)).toEqual([]);
  });
  it("says the plans couldn't load, with a retry and no Free, while a section's cards are all packs' and none is on sale", async () => {
    // A section like RealInfoBot's: no Free card, and a card for a pack, which shows only while the pack is on sale.
    const planDisplay = { plans: [{ pack: "pack-500-180" }] };
    const onSale = { packOffers: [{ code: "pack-500-180", names: { en: "500 minutes" }, minutes: 500, voiceSeconds: 30_000, days: 180, amountCents: 9_900, currency: "cad", smsSegments: 50, outboundCalls: 20, chatUnits: 50, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable: true }], packCheckout: { refusal: null, endsSubscription: null } };
    const status = { checkoutAvailable: true, effectivePlan: "free_cloud", availableCheckoutPlans: [], availableCheckoutIntervals: { starter: [], pro: [] }, plans: builtInBillingPlanList(), planDisplay };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [business()] });
    client.setQueryData(["billing", "business"], { ...status, packOffers: [] });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/billing?")) return Response.json({ ...status, ...onSale });
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingPlanSurface freeOffered={false} /></QueryClientProvider>);
    expect(screen.getByText("plan.loadFailed")).toBeTruthy();
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
    expect(screen.queryByRole("button", { name: "plan.tiers.free_cloud.cta" })).toBeNull();
    // Once an apply has put the pack on sale, Try again shows its card.
    await userEvent.click(screen.getByRole("button", { name: "plan.retry" }));
    expect(await screen.findByRole("heading", { level: 3, name: "500 minutes" })).toBeTruthy();
    expect(screen.queryByText("plan.loadFailed")).toBeNull();
  });
  it("selects the only configured interval and disables unavailable plans", async () => {
    setup(false, true);
    await waitFor(() => expect(screen.getByRole("tab", { name: "plan.billingInterval.monthly" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("button", { name: "plan.tiers.starter.cta.monthly" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "plan.tiers.pro.cta.monthly" }).hasAttribute("disabled")).toBe(false);
  });
});

describe("prepaid packs during onboarding", () => {
  const offer = (code: string, minutes: number, days: number | null, checkoutAvailable = true) => ({ code, names: { en: code }, minutes, voiceSeconds: minutes * 60, days, amountCents: 9_900, currency: "cad", smsSegments: 50, outboundCalls: 20, chatUnits: 50, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable });
  const onSale = { packOffers: [offer("pack-500-180", 500, 180), offer("pack-500-365", 500, 365)], packCheckout: { refusal: null, endsSubscription: null } };
  /** The pack checkout's answers: the POST's checkout, then what its GET reads, and billing as it reads after the payment. */
  function servePacks(status: Record<string, unknown>, billingNow: Record<string, unknown> = { effectivePlan: "prepaid" }) {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/onboarding/stage?")) return moved(init);
      if (url === "/api/billing/packs/checkout" && init?.method === "POST") return Response.json({ checkoutId: "pc-1" }, { status: 202 });
      if (url.startsWith("/api/billing/packs/checkout?")) return Response.json({ checkoutUrl: null, error: null, synced: status.status === "paid", refusal: null, providerName: "Stripe", ...status });
      if (url.startsWith("/api/billing?")) return Response.json({ checkoutAvailable: true, availableCheckoutPlans: ["pro"], availableCheckoutIntervals: { starter: [], pro: ["monthly", "annual"] }, plans: builtInBillingPlanList(), ...billingNow });
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }
  /** Back from a pack's payment page, with its checkout reading status from the first request. */
  function renderReturn(status: Record<string, unknown>, effectivePlan = "free_cloud", billingNow?: Record<string, unknown>) {
    route.search = new URLSearchParams("pack=success&packCheckoutId=pc-1");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [business()] });
    client.setQueryData(["billing", "business"], { checkoutAvailable: true, effectivePlan, availableCheckoutPlans: ["pro"], availableCheckoutIntervals: { starter: [], pro: ["monthly", "annual"] }, plans: builtInBillingPlanList() });
    const fetchMock = servePacks(status, billingNow);
    render(<StrictMode><QueryClientProvider client={client}><OnboardingPlanSurface /></QueryClientProvider></StrictMode>);
    return fetchMock;
  }

  it("offers no pack when none is on sale, as before packs", () => {
    setup();
    expect(screen.queryByText("plan.packs.title")).toBeNull();
    expect(screen.queryByRole("tablist", { name: "plan.packs.lengthLabel" })).toBeNull();
  });

  it("offers the packs on sale after the plans, in the plans' cards, a tab for each length, and records the choice and its checkout as prepaid", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    setup(false, false, "free_cloud", builtInBillingPlanList(), onSale);
    const fetchMock = servePacks({ status: "ready", checkoutUrl: "https://pay.example/pc-1" });
    expect(screen.getByRole("heading", { level: 2, name: "plan.packs.title" })).toBeTruthy();
    expect(screen.getByText("plan.packs.description")).toBeTruthy();
    // The plans' four cards, then the shortest length's pack in a card of the same kind, priced for its length.
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["plan.tiers.free_cloud.name", "plan.tiers.starter.name", "plan.tiers.pro.name", "plan.tiers.enterprise.name", "pack-500-180"]);
    const pack = screen.getByRole("heading", { level: 3, name: "pack-500-180" }).closest("section")!;
    expect(within(pack).getByText("CA$99")).toBeTruthy();
    expect(within(pack).getByText("common:planDisplay.perDays")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("common:planDisplay.perDays", { count: 180, amount: "180" });
    expect(within(pack).getByText("plan.packs.cardDescription")).toBeTruthy();
    expect(translate).toHaveBeenCalledWith("plan.packs.cardDescription", { minutes: "500", days: "common:planDisplay.days" });
    expect(within(pack).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["common:planDisplay.bullets.voiceMinutes", "common:planDisplay.bullets.receptionists", "common:planDisplay.bullets.businessNumbers", "common:planDisplay.bullets.alertSmsSegments", "common:planDisplay.bullets.outboundCallAttempts"]);
    // The second length, 365 days, of the two the 500 minutes are sold for.
    const lengths = screen.getByRole("tablist", { name: "plan.packs.lengthLabel" });
    await userEvent.click(within(lengths).getAllByRole("tab")[1]!);
    expect(screen.getAllByRole("heading", { level: 3 }).at(-1)!.textContent).toBe("pack-500-365");
    await userEvent.click(screen.getByRole("button", { name: "plan.packs.cta" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.example/pc-1"));
    const [, init] = fetchMock.mock.calls.find(([url]) => url === "/api/billing/packs/checkout")!;
    expect(JSON.parse(String(init!.body))).toEqual({ businessId: "business", pack: "pack-500-365" });
    telemetryRef.current!.expectEvent("web.onboarding.plan_selected", { businessId: "business", plan: "prepaid" });
    telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_started", { businessId: "business", plan: "prepaid" });
    // The plans wait while the pack's checkout opens.
    expect(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }).hasAttribute("disabled")).toBe(true);
  });

  it("says why a pack can't be bought here, and offers none on a plan that sells none", () => {
    setup(false, false, "free_cloud", builtInBillingPlanList(), { packOffers: [offer("pack-500-180", 500, 180, false)], packCheckout: { refusal: null, endsSubscription: null } });
    expect(screen.getByRole("button", { name: "plan.packs.cta" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("billing.packs.unavailable")).toBeTruthy();
    cleanup();
    setup(false, false, "free_cloud", builtInBillingPlanList(), { ...onSale, packCheckout: { refusal: "managed_plan", endsSubscription: null } });
    expect(screen.queryByText("plan.packs.title")).toBeNull();
  });

  describe("packs billing.json gives cards of their own", () => {
    const words = (en: string) => ({ en });
    // Free, a card for each of two packs on sale, and one for a pack that isn't.
    const planDisplay = { plans: [{ plan: "free_cloud" }, { pack: "pack-500-180", button: words("Get it") }, { pack: "pack-500-365", popular: true, badge: words("Best value"), description: words("{{voiceMinutes}} minutes for {{appName}}"), bullets: ["voiceMinutes", words("Lasts {{days}} days for {{price}}")] }, { pack: "pack-missing" }], comparison: [] };
    const card = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("section")!;
    const bullets = (name: string) => within(card(name)).getAllByRole("listitem").map((item) => item.textContent);

    it("shows them among the plans in the section's order, with no Prepaid plans heading, each a plan's card priced for its length and filled from the pack", () => {
      setup(false, false, "free_cloud", builtInBillingPlanList(), { ...onSale, planDisplay });
      expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["plan.tiers.free_cloud.name", "pack-500-180", "pack-500-365"]);
      expect(screen.queryByText("plan.packs.title")).toBeNull();
      expect(screen.queryByRole("tablist", { name: "plan.packs.lengthLabel" })).toBeNull();
      expect(within(card("pack-500-365")).getByText("Best value")).toBeTruthy();
      expect(within(card("pack-500-180")).queryByText("plan.popular")).toBeNull();
      for (const name of ["pack-500-180", "pack-500-365"]) {
        expect(within(card(name)).getByText("CA$99")).toBeTruthy();
        expect(within(card(name)).getByText("common:planDisplay.perDays")).toBeTruthy();
      }
      expect(translate).toHaveBeenCalledWith("common:planDisplay.perDays", { count: 365, amount: "365" });
      expect(within(card("pack-500-365")).getByText("500 minutes for LobbyStack")).toBeTruthy();
      // Its minutes are said in a plan card's words, with no overage rate.
      expect(bullets("pack-500-365")).toEqual(["common:planDisplay.bullets.voiceMinutes", "Lasts 365 days for CA$99"]);
      expect(translate).toHaveBeenCalledWith("common:planDisplay.bullets.voiceMinutes", { count: 500, amount: "500" });
      // A card the section gives no words takes the built-in ones: its length, and a plan's allowances.
      expect(within(card("pack-500-180")).getByText("plan.packs.cardDescription")).toBeTruthy();
      expect(bullets("pack-500-180")).toEqual(["common:planDisplay.bullets.voiceMinutes", "common:planDisplay.bullets.receptionists", "common:planDisplay.bullets.businessNumbers", "common:planDisplay.bullets.alertSmsSegments", "common:planDisplay.bullets.outboundCallAttempts"]);
      expect(screen.getByRole("button", { name: "plan.packs.cta" })).toBeTruthy();
    });

    it("buys the card's pack, and records the choice and its checkout as prepaid", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign });
      setup(false, false, "free_cloud", builtInBillingPlanList(), { ...onSale, planDisplay });
      const fetchMock = servePacks({ status: "ready", checkoutUrl: "https://pay.example/pc-1" });
      await userEvent.click(screen.getByRole("button", { name: "Get it" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.example/pc-1"));
      const [, init] = fetchMock.mock.calls.find(([url]) => url === "/api/billing/packs/checkout")!;
      expect(JSON.parse(String(init!.body))).toEqual({ businessId: "business", pack: "pack-500-180" });
      telemetryRef.current!.expectEvent("web.onboarding.plan_selected", { businessId: "business", plan: "prepaid" });
      telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_started", { businessId: "business", plan: "prepaid" });
      // Every card waits while the pack's checkout opens.
      expect(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }).hasAttribute("disabled")).toBe(true);
      expect(screen.getByRole("button", { name: "plan.packs.cta" }).hasAttribute("disabled")).toBe(true);
    });

    it("says why a card's pack can't be bought, and shows no card for a pack the plan doesn't sell", () => {
      setup(false, false, "free_cloud", builtInBillingPlanList(), { packOffers: [offer("pack-500-180", 500, 180, false), offer("pack-500-365", 500, 365)], packCheckout: { refusal: null, endsSubscription: null }, planDisplay });
      expect(screen.getByRole("button", { name: "Get it" }).hasAttribute("disabled")).toBe(true);
      expect(within(card("pack-500-180")).getByText("billing.packs.unavailable")).toBeTruthy();
      expect(screen.getByRole("button", { name: "plan.packs.cta" }).hasAttribute("disabled")).toBe(false);
      expect(screen.getAllByText("billing.packs.unavailable")).toHaveLength(1);
      cleanup();
      setup(false, false, "free_cloud", builtInBillingPlanList(), { ...onSale, packCheckout: { refusal: "pack_not_sold_on_plan", endsSubscription: null }, planDisplay });
      expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["plan.tiers.free_cloud.name"]);
    });

    it("asks first when the pack's payment ends the business's plan, then buys that card's pack", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign });
      setup(false, false, "free_cloud", builtInBillingPlanList(), { ...onSale, packCheckout: { refusal: null, endsSubscription: { plan: "starter", promo: false, periodEnd: null } }, planDisplay });
      const fetchMock = servePacks({ status: "ready", checkoutUrl: "https://pay.example/pc-1" });
      await userEvent.click(screen.getByRole("button", { name: "plan.packs.cta" }));
      expect(await screen.findByText("billing.packs.endsPlanDialog.title")).toBeTruthy();
      expect(fetchMock.mock.calls.some(([url]) => url === "/api/billing/packs/checkout")).toBe(false);
      await userEvent.click(screen.getByRole("button", { name: "billing.packs.endsPlanDialog.confirm" }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.example/pc-1"));
      const [, init] = fetchMock.mock.calls.find(([url]) => url === "/api/billing/packs/checkout")!;
      expect(JSON.parse(String(init!.body))).toEqual({ businessId: "business", pack: "pack-500-365" });
    });
  });

  it("waits for a pack's payment after the provider sends them back, records the checkout once, and goes on to the website step", async () => {
    // The pack is in force once paid, which must not stop the return on the current-plan screen.
    const fetchMock = renderReturn({ status: "paid" }, "prepaid");
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(fetchMock).toHaveBeenCalledWith("/api/billing/packs/checkout?checkoutId=pc-1&businessId=business", expect.anything());
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
    telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_completed", { businessId: "business", plan: "prepaid" });
    expect(telemetryRef.current!.events.filter((event) => event.name === "web.onboarding.plan_checkout_completed")).toHaveLength(1);
    expect(screen.queryByText("plan.current.prepaidTitle")).toBeNull();
  });

  it("says a pack's payment failed and shows the plans again", async () => {
    const fetchMock = renderReturn({ status: "failed", error: "The payment failed." });
    expect(await screen.findByText("plan.packs.failed")).toBeTruthy();
    expect(route.router.replace).toHaveBeenCalledWith("/onboarding/plan");
    expect(route.router.replace).not.toHaveBeenCalledWith("/onboarding/website");
    expect(stageMoves(fetchMock)).toEqual([]);
  });

  it("goes on without the pack when a plan bought meanwhile came first, and says the pack wasn't added", async () => {
    const fetchMock = renderReturn({ status: "paid", packStatus: "replaced", synced: false }, "starter", { effectivePlan: "starter" });
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(translate).toHaveBeenCalledWith("billing.packs.toast.gaveWay");
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
    // The plan's own checkout reported its purchase; the pack's never arrived as one.
    expect(telemetryRef.current!.events.filter((event) => event.name === "web.onboarding.plan_checkout_completed")).toHaveLength(0);
  });

  it("reads billing again after the payment, which this page read before it, and moves on without waiting for it", async () => {
    const fetchMock = renderReturn({ status: "paid" }, "free_cloud");
    const served = fetchMock.getMockImplementation()!;
    // The new read never answers, and the step is left all the same.
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => url.startsWith("/api/billing?") ? new Promise<Response>(() => undefined) : served(url, init));
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(fetchMock).toHaveBeenCalledWith("/api/billing?businessId=business", expect.anything());
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
  });

  it("moves on when billing can't be read again after the payment", async () => {
    const fetchMock = renderReturn({ status: "paid" }, "free_cloud");
    const served = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => url.startsWith("/api/billing?") ? Response.json({ error: "Unavailable" }, { status: 503 }) : served(url, init));
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
  });

  it("says a pack's payment was refunded before it arrived and shows the plans again", async () => {
    renderReturn({ status: "paid", packStatus: "refunded", synced: false });
    expect(await screen.findByText("plan.packs.refunded")).toBeTruthy();
    expect(screen.queryByText("plan.packs.failed")).toBeNull();
    expect(route.router.replace).toHaveBeenCalledWith("/onboarding/plan");
    expect(route.router.replace).not.toHaveBeenCalledWith("/onboarding/website");
  });

  it("says a payment that hasn't arrived is processing, and checks again when asked", async () => {
    const fetchMock = renderReturn({ status: "expired", error: "This payment page expired." });
    expect(await screen.findByText("plan.packs.processing")).toBeTruthy();
    const reads = () => fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/billing/packs/checkout?")).length;
    const before = reads();
    servePacks({ status: "paid" });
    await userEvent.click(screen.getByRole("button", { name: "plan.packs.checkAgain" }));
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(before).toBeGreaterThan(0);
  });

  it("lets a business already on a pack go on to the website step", async () => {
    const fetchMock = setup(false, false, "prepaid");
    expect(screen.getByText("plan.current.prepaidTitle")).toBeTruthy();
    expect(screen.getByText("plan.current.prepaidDescription")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "plan.continue" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
  });

  describe("back on the plan step from the number step, as a business whose plan includes no number is sent", () => {
    beforeEach(() => { storedStage = "phone_number"; });

    it("goes on to the number step after paying for a pack with a number to pick, as the server answers", async () => {
      const fetchMock = renderReturn({ status: "paid" }, "free_cloud");
      await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/number"));
      expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "phone_number" })]);
      telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_completed", { businessId: "business", plan: "prepaid" });
    });

    it("goes past the number step after paying for a pack that includes no number, as the server answers from the plan in force", async () => {
      // Billing as this page read it before the payment says Free: the step that follows is the server's to say.
      serverStep = "attribution";
      const fetchMock = renderReturn({ status: "paid" }, "free_cloud");
      await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/attribution"));
      expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "phone_number" })]);
      expect(route.router.replace).not.toHaveBeenCalledWith("/onboarding/number");
      telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_completed", { businessId: "business", plan: "prepaid" });
    });

    it("goes past the number step when a pack gave way to a promo plan that includes no number", async () => {
      serverStep = "attribution";
      const fetchMock = renderReturn({ status: "paid", packStatus: "replaced", synced: false }, "free_cloud", { effectivePlan: "starter" });
      await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/attribution"));
      expect(translate).toHaveBeenCalledWith("billing.packs.toast.gaveWay");
      expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "phone_number" })]);
    });

    it("goes past the number step from Continue when the plan in force includes no number", async () => {
      serverStep = "attribution";
      const fetchMock = setup(false, false, "prepaid");
      await userEvent.click(screen.getByRole("button", { name: "plan.continue" }));
      await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/attribution"));
      expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "phone_number" })]);
      expect(route.router.push).not.toHaveBeenCalledWith("/onboarding/number");
    });
  });
});

describe("leaving the plan step, by the stage the business is stored on", () => {
  const paidReturn = () => { route.search = new URLSearchParams("checkout=success&requestId=returned-checkout"); return setup(true); };

  it("moves a business on the plan step on to the website step, whichever way it leaves", async () => {
    const free = setup();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(free)).toEqual([JSON.stringify({ to: "website" })]);
    cleanup();
    const paid = paidReturn();
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(paid)).toEqual([JSON.stringify({ to: "website" })]);
  });

  it.each([["website", "/onboarding/website"], ["knowledge", "/onboarding/knowledge"], ["greeting", "/onboarding/greeting"]])("returns a business back here from the %s step to that step, and moves nothing", async (stage, path) => {
    storedStage = stage;
    const free = setup();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith(path));
    expect(route.router.push).toHaveBeenCalledTimes(1);
    expect(stageMoves(free)).toEqual([]);
    cleanup();
    // The same after a payment: back from the payment page to the step it left.
    const paid = paidReturn();
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith(path));
    expect(stageMoves(paid)).toEqual([]);
    telemetryRef.current!.expectEvent("web.onboarding.plan_checkout_completed", { businessId: "business", plan: "pro" });
    cleanup();
    route.search = new URLSearchParams();
    route.router.push.mockClear();
    // And for a business that already has its plan.
    const kept = setup(false, false, "pro");
    await userEvent.click(screen.getByRole("button", { name: "plan.continue" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith(path));
    expect(stageMoves(kept)).toEqual([]);
  });

  it.each(["phone_number", "phone_number_claiming", "attribution", "complete"])("sends a business back here from the %s stage to the last step on Free", async (stage) => {
    storedStage = stage;
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/attribution"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "attribution" })]);
  });

  it.each(["phone_number", "phone_number_claiming", "attribution", "complete"])("asks for the number step after a payment from the %s stage, and opens the step the server answers with", async (stage) => {
    storedStage = stage;
    const withNumber = paidReturn();
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/number"));
    expect(stageMoves(withNumber)).toEqual([JSON.stringify({ to: "phone_number" })]);
    cleanup();
    route.router.replace.mockClear();
    // A promo plan without a number to pick: the server answers with the last step.
    serverStep = "attribution";
    const withoutNumber = paidReturn();
    await waitFor(() => expect(route.router.replace).toHaveBeenCalledWith("/onboarding/attribution"));
    expect(stageMoves(withoutNumber)).toEqual([JSON.stringify({ to: "phone_number" })]);
    expect(route.router.replace).not.toHaveBeenCalledWith("/onboarding/number");
  });

  it("asks for the website step when the list doesn't say the stage, and opens the step the server answers with", async () => {
    storedStage = undefined;
    const fetchMock = setup();
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(stageMoves(fetchMock)).toEqual([JSON.stringify({ to: "website" })]);
  });

  it("opens the page of the step it asked for when the answer names none", async () => {
    const fetchMock = setup();
    fetchMock.mockImplementation(async () => Response.json({ ok: true }));
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/onboarding/website"));
  });

  it("says so and stays on the plans when the server refuses the move", async () => {
    const fetchMock = setup();
    fetchMock.mockImplementation(async () => Response.json({ error: "Invalid onboarding transition." }, { status: 409 }));
    await userEvent.click(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }));
    expect(await screen.findByText("Invalid onboarding transition.")).toBeTruthy();
    expect(route.router.push).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "plan.tiers.free_cloud.cta" }).hasAttribute("disabled")).toBe(false));
  });
});
