// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { billingIntervals, billingProfileSchema, brandBillingPlans, brandPlanDisplay, perMonthCents, resolveBillingPacks, resolveBillingPlans, type BillingDisplay, type BillingPlanList, type BrandBillingPlan, type CloudBillingPlanSlug, type PlanDisplayEntry } from "@lobbystack/shared";

import { createI18nInstance } from "@/i18n";
import { formatMoney } from "@/lib/billing-plans";
import { localeResources } from "@/lib/i18n-resources";
import { offersFree } from "@/lib/plan-display";
import type { SupportedLocale } from "@/lib/locale";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";
import exampleFile from "../../../../packages/shared/src/brands/testing/plans-and-packs.billing.json";
import realInfoBotFile from "../../../../brands/realinfobot/billing.json";
import { OnboardingPlanSurface } from "./onboarding-plan-surface";
import { UpgradePlanDialog } from "./upgrade-plan-dialog";

type DialogProps = ComponentProps<typeof UpgradePlanDialog>;

// The plan screens with billing.json's display section, in the real words of each language.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));

const locales = ["en", "fr", "es", "sr"] as const satisfies readonly SupportedLocale[];
type Bundle = Record<string, any>;

beforeEach(() => {
  telemetryRef.current = createRecordedBrowserTelemetry();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { throw new Error(`Unexpected request ${url}`); }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Plan rows as GET /api/billing lists them before an apply. */
function planList(rows: readonly BrandBillingPlan[]): BillingPlanList {
  return {
    currency: rows.flatMap((row) => row.prices)[0]?.currency ?? "usd",
    source: "built_in",
    plans: rows.map((row) => ({
      slug: row.code as CloudBillingPlanSlug,
      custom: row.custom,
      overagesBillable: row.overage,
      included: { voiceSeconds: row.voice_sec, alertSmsSegments: row.sms_seg, outboundCallAttempts: row.calls_out, chatAiUnits: row.chat_units, aiSmsSegments: row.ai_sms_seg, knowledgeStorageBytes: row.kb_bytes, businessNumbers: row.numbers, receptionists: row.receptionists },
      overageRates: { voiceMinuteCents: row.voice_rate, alertSmsSegmentCents: row.sms_rate, outboundCallAttemptCents: row.call_rate, aiSmsSegmentCents: row.ai_sms_rate },
      sortOrder: row.sort,
      prices: billingIntervals.flatMap((interval) => row.prices.filter((price) => price.period === interval).map((price) => ({ interval, currency: price.currency, amountCents: price.cents, monthlyAmountCents: perMonthCents(interval, price.cents), checkoutAvailable: false }))),
    })),
  };
}

/** A brand's plans as GET /api/billing lists them before an apply: the ones its build carries. */
const brandPlanList = (brand: string): BillingPlanList => planList(brandBillingPlans(brand)!);

// The example file of plans and packs: RealInfoBot's file before it moved to listing packs on 2026-11-10,
// with Starter and Pro sold and a display section that copies the built-in words.
const example = billingProfileSchema.parse(exampleFile);
const examplePlans = (): BillingPlanList => planList(resolveBillingPlans(example).flatMap((plan) => (plan.code === plan.tier ? [{ ...plan, code: plan.tier }] : [])));
const exampleDisplay: BillingDisplay | null = example.display ?? null;

function i18nFor(locale: SupportedLocale) {
  const resources = localeResources[locale] as Record<string, Bundle>;
  return createI18nInstance({ locale, resources: { common: resources.common!, onboarding: resources.onboarding!, settings: resources.settings! } });
}

const onboardingWords = (locale: SupportedLocale) => (localeResources[locale] as Record<string, Bundle>).onboarding!.plan;

/** The onboarding plan step for a business on Free, with nothing to buy yet, offering Free as its page does: where the section gives it a card. */
function renderPlanStep(locale: SupportedLocale, billing: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", active: true }] });
  client.setQueryData(["billing", "business"], { checkoutAvailable: false, effectivePlan: "free_cloud", availableCheckoutPlans: [], availableCheckoutIntervals: { starter: [], pro: [] }, ...billing });
  return render(<I18nextProvider i18n={i18nFor(locale)}><QueryClientProvider client={client}><OnboardingPlanSurface freeOffered={offersFree(billing.planDisplay as BillingDisplay | null | undefined)} /></QueryClientProvider></I18nextProvider>);
}

function renderDialog(locale: SupportedLocale, plans: BillingPlanList, display: BillingDisplay | null, extra: Partial<DialogProps> = {}) {
  const i18n = i18nFor(locale);
  return render(<I18nextProvider i18n={i18n}><UpgradePlanDialog availableCheckoutIntervals={{ starter: [], pro: [] }} availableCheckoutPlans={[]} billingInterval={null} currentPlan="free_cloud" display={display} loading={null} loadingPlan={null} locale={locale} onBillingIntervalChange={vi.fn()} onContactEnterprise={vi.fn()} onOpenChange={vi.fn()} onStartCheckout={vi.fn()} open plans={plans} t={i18n.getFixedT(locale, "settings")} {...extra} /></I18nextProvider>);
}

/** The card named name. */
function cardOfName(name: string): HTMLElement {
  return screen.getByRole("heading", { level: 3, name }).closest("section")!;
}

/** Each card's name and bullets, in order. */
function cardBullets(root: HTMLElement): Array<[string, string[]]> {
  return within(root).getAllByRole("list").map((list) => [list.closest("section")!.querySelector("h3")!.textContent!, within(list).getAllByRole("listitem").map((item) => item.textContent!)]);
}

describe.each(locales)("a section that copies the built-in words, in %s", (locale) => {
  const plans = examplePlans();
  const display = exampleDisplay;

  it("shows the onboarding plan step word for word as the built-in page, on both tabs", async () => {
    expect(display?.plans).toHaveLength(4);
    const shown = async (planDisplay: BillingDisplay | null) => {
      const { container, unmount } = renderPlanStep(locale, { plans, planDisplay });
      const annual = container.innerHTML;
      await userEvent.click(screen.getByRole("tab", { name: onboardingWords(locale).billingInterval.monthly }));
      const monthly = container.innerHTML;
      unmount();
      return { annual, monthly };
    };
    const builtIn = await shown(null);
    const fromFile = await shown(display);
    expect(fromFile.annual).toBe(builtIn.annual);
    expect(fromFile.monthly).toBe(builtIn.monthly);
    expect(fromFile.monthly).not.toBe(fromFile.annual);
  });

  it("gives the upgrade dialog's cards the plan step's bullets, so a business reads the same words in both places", () => {
    const step = renderPlanStep(locale, { plans, planDisplay: display });
    const stepBullets = cardBullets(step.container);
    step.unmount();
    renderDialog(locale, plans, display);
    const names = (localeResources[locale] as Record<string, Bundle>).settings!.billing.upgradeDialog.plans;
    expect(cardBullets(screen.getByRole("dialog"))).toEqual(stepBullets.map(([, bullets], index) => [names[(["free_cloud", "starter", "pro", "enterprise"] as const)[index]!].name, bullets]));
  });
});

describe("a section that copies the built-in words, in English", () => {
  const plans = examplePlans();

  it("prints the plans' own numbers and the short-call rule from the code", () => {
    renderPlanStep("en", { plans, planDisplay: exampleDisplay });
    expect(cardBullets(document.body).slice(0, 2)).toEqual([
      ["Free", ["30 browser voice minutes included", "1 receptionist", "No telephone number", "Community support"]],
      ["Starter", ["150 voice minutes included\nThen CA$0.20/min", "1 receptionist", "1 dedicated business number", "50 alert SMS segments", "Email support"]],
    ]);
    expect(screen.getByText("Billed annually. Includes 150 voice minutes that reset monthly.")).toBeTruthy();
    expect(screen.getByText("Try LobbyStack with enough usage to see it work.")).toBeTruthy();
    expect(screen.getByText("Calls under 10s excluded from billing")).toBeTruthy();
    expect(screen.getByText(/^Test 30 browser voice minutes on Free/)).toBeTruthy();
  });

  it("leaves the upgrade dialog's English as it was", () => {
    const builtIn = renderDialog("en", plans, null);
    const before = screen.getByRole("dialog").textContent;
    builtIn.unmount();
    renderDialog("en", plans, exampleDisplay);
    expect(screen.getByRole("dialog").textContent).toBe(before);
  });
});

describe("a display section of a brand's own", () => {
  const plans = examplePlans();
  const words = (text: string) => ({ en: text, fr: `${text} (fr)`, es: `${text} (es)`, sr: `${text} (sr)` });
  const section: BillingDisplay = {
    defaultInterval: "monthly",
    plans: [
      { plan: "pro", popular: true, description: words("{{voiceMinutes}} minutes, then {{voiceMinuteRate}} each, on {{appName}}"), button: { monthly: words("Pro by the month"), annual: words("Pro by the year") }, bullets: ["voiceMinutes", "knowledgeStorage", "outboundCallAttempts", "chatAiUnits", words("Up to {{receptionists}} receptionists")] },
      { plan: "starter", bullets: ["receptionists", "businessNumbers"] },
    ],
    comparisonTitle: words("Pro or Starter"),
    comparisonIntro: words("Free gives {{free_cloud.voiceMinutes}} minutes; Pro {{pro.voiceMinutes}}."),
    comparison: [{
      group: words("What you get"),
      rows: ["voiceMinutes", { row: "businessNumbers", label: words("Lines"), values: { starter: "custom" } }, { label: words("Onboarding call"), values: { pro: true, starter: words("{{voiceMinuteRate}}/min") } }, "shortCalls"],
    }],
    packs: { title: words("Top up"), description: words("Minutes once, from {{starter.voiceMinuteRate}}."), button: words("Buy minutes") },
  };
  const pack = { code: "pack_500_180", names: { en: "500 minutes" }, minutes: 500, voiceSeconds: 30_000, days: 180, amountCents: 11_900, currency: "cad", smsSegments: 50, outboundCalls: 20, chatUnits: 50, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable: true };

  it("shows its cards in its order with its popular plan and words, the plans' numbers, and only its plans in the comparison", async () => {
    const { container } = renderPlanStep("en", { plans, planDisplay: section, packOffers: [pack], packCheckout: { refusal: null, endsSubscription: null } });
    expect(cardBullets(container)).toEqual([
      ["Pro", ["500 voice minutes included\nThen CA$0.18/min", "20 MB knowledge base", "100 transfer attempts", "200 website chats", "Up to 5 receptionists"]],
      ["Starter", ["1 receptionist", "1 dedicated business number"]],
      // A pack the section gives no card follows the plans in a card of the same kind, with a plan's built-in bullets.
      ["500 minutes", ["500 voice minutes included", "1 receptionist", "1 dedicated business number", "50 alert SMS segments", "20 transfer attempts"]],
    ]);
    // It opens on Monthly, and a card without words of its own keeps the built-in ones.
    expect(screen.getByRole("tab", { name: "Monthly" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("500 minutes, then CA$0.18 each, on LobbyStack")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pro by the month" })).toBeTruthy();
    expect(screen.getByText("Billed monthly. Includes 150 voice minutes that reset monthly.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start free" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Contact us" })).toBeNull();
    const proCard = screen.getByRole("button", { name: "Pro by the month" }).closest("section")!;
    expect(within(proCard).getByText("Popular")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: /^Annual/ }));
    expect(screen.getByRole("button", { name: "Pro by the year" })).toBeTruthy();
    // The prepaid plans take its words, with any plan's values: their heading, its line, and each pack card's button.
    expect(screen.getByRole("heading", { level: 2, name: "Top up" })).toBeTruthy();
    expect(screen.getByText("Minutes once, from CA$0.20.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Buy minutes" })).toBeTruthy();
    // The pack's price is followed by its length, as a plan's is by its month.
    expect(cardOfName("500 minutes").textContent).toContain("CA$119/180 days");
    // The comparison: its title and intro, a column for each card, and its rows.
    expect(screen.getByRole("heading", { level: 2, name: "Pro or Starter" })).toBeTruthy();
    expect(screen.getByText("Free gives 30 minutes; Pro 500.")).toBeTruthy();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Feature", "ProPopular", "Starter"]);
    const cells = (label: string) => within(within(table).getByText(label).closest("tr")!).getAllByRole("cell").slice(1).map((cell) => cell.textContent);
    expect(within(table).getByText("What you get")).toBeTruthy();
    expect(cells("Voice minutes")).toEqual(["500 includedthen CA$0.18/min", "150 includedthen CA$0.20/min"]);
    expect(cells("Lines")).toEqual(["1 dedicated", "Custom"]);
    expect(cells("Onboarding call")).toEqual(["Included", "CA$0.20/min"]);
    expect(cells("Calls under 10s excluded from billing")).toEqual(["Included", "Included"]);
  });

  it("speaks the visitor's language, with numbers and rates as it writes them", () => {
    renderPlanStep("fr", { plans, planDisplay: section });
    const rate = formatMoney(18, "cad", "fr");
    expect(cardBullets(document.body)[0]).toEqual(["Pro", [`500 minutes vocales incluses\nPuis ${rate}/min`, "20 Mo de stockage des connaissances", "100 tentatives de transfert", "200 conversations de clavardage du site", "Up to 5 receptionists (fr)"]]);
    const proCard = screen.getAllByRole("list")[0]!.closest("section")!;
    expect(proCard.querySelector("p")!.textContent).toBe(`500 minutes, then ${rate} each, on LobbyStack (fr)`);
  });

  it("shows no comparison when the section empties it", () => {
    renderPlanStep("en", { plans, planDisplay: { comparison: [] } });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Compare plans in detail")).toBeNull();
    // The cards stay the built-in four.
    expect(cardBullets(document.body).map(([plan]) => plan)).toEqual(["Free", "Starter", "Pro", "Enterprise"]);
  });

  it("gives the upgrade dialog the same cards and bullets, with its own price line and buttons", () => {
    renderDialog("en", plans, section);
    const dialog = screen.getByRole("dialog");
    expect(cardBullets(dialog)).toEqual([
      ["Pro", ["500 voice minutes included\nThen CA$0.18/min", "20 MB knowledge base", "100 transfer attempts", "200 website chats", "Up to 5 receptionists"]],
      ["Starter", ["1 receptionist", "1 dedicated business number"]],
    ]);
    expect(within(dialog).getByRole("tab", { name: "Monthly" }).getAttribute("aria-selected")).toBe("true");
    expect(within(dialog).getAllByText("Per month, billed monthly")).toHaveLength(2);
    expect(within(dialog).getByRole("button", { name: "Upgrade to Pro" })).toBeTruthy();
  });
});

describe("plans sold monthly only, as on Stripe as merchant of record", () => {
  const monthlyOnly = () => {
    const plans = examplePlans();
    for (const plan of plans.plans) plan.prices = plan.prices.filter((price) => price.interval === "monthly");
    return plans;
  };

  it("shows no Annual tab on the plan step, and prices the month", () => {
    renderPlanStep("en", { plans: monthlyOnly(), planDisplay: null });
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Monthly"]);
    expect(screen.getByRole("tab", { name: "Monthly" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("CA$37")).toBeTruthy();
    expect(screen.getByText("CA$87")).toBeTruthy();
  });

  it("shows no Annual tab in the upgrade dialog", () => {
    renderDialog("en", monthlyOnly(), null);
    expect(within(screen.getByRole("dialog")).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Monthly"]);
  });
});

describe("RealInfoBot's listing packs", () => {
  const plans = brandPlanList("realinfobot");
  const display = brandPlanDisplay("realinfobot");
  // The packs as GET /api/billing lists them once the brand's file is applied, in their order.
  const packOffers = resolveBillingPacks(billingProfileSchema.parse(realInfoBotFile)).map((pack) => ({ code: pack.code, names: pack.names, minutes: pack.voice_sec / 60, voiceSeconds: pack.voice_sec, days: pack.days, amountCents: pack.price.cents, currency: pack.price.currency, smsSegments: pack.sms_seg, outboundCalls: pack.calls_out, chatUnits: pack.chat_units, knowledgeStorageBytes: pack.kb_bytes, numbers: pack.numbers, receptionists: pack.receptionists, aiSmsSegments: pack.ai_sms_seg, checkoutAvailable: true }));
  const onSale = { packOffers, packCheckout: { refusal: null, endsSubscription: null } };
  const packCards: Array<[string, string[]]> = [
    ["Try it: 1 listing, 180 days", ["Your sign answers every inquiry, day or night", "250 voice minutes included", "1 dedicated business number", "Active 180 days, then it expires"]],
    ["3 listings, 365 days", ["Everything in a single listing, times three", "Up to 3 listings at once", "750 voice minutes included"]],
    ["Pro: 6 listings, 365 days", ["Everything in a single listing, times six", "Up to 6 listings at once", "1,500 voice minutes included", "For agents who always have a sign up"]],
  ];
  /** The card a text is on, by its name. */
  const cardOf = (text: string) => screen.getByText(text).closest("section")!.querySelector("h3")!.textContent;
  // The Free card the brand's file had until 2026-12-04, when RealInfoBot stopped offering Free at sign-up: a plan's card to draw a pack's beside.
  const freeCard: PlanDisplayEntry = { plan: "free_cloud", bullets: ["voiceMinutes", "receptionists", "businessNumbers", { en: "Community support", fr: "Support communautaire", es: "Soporte de la comunidad", sr: "Podrška zajednice" }] };
  const withFree: BillingDisplay = { ...display!, plans: [freeCard, ...display!.plans!] };

  it("offers no Free: a card for each pack on the plan step, as on the brand's pricing table, with no tabs, comparison or Prepaid plans section", () => {
    expect(offersFree(display)).toBe(false);
    renderPlanStep("en", { plans, planDisplay: display, ...onSale });
    expect(cardBullets(document.body)).toEqual(packCards);
    expect(screen.queryByRole("heading", { level: 3, name: "Free" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start free" })).toBeNull();
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByText("Upgrade with a listing pack")).toBeNull();
    // Each pack's price for its length, as a plan's is for its month, and the middle pack the popular one under the brand's badge.
    expect(["CA$99", "CA$249", "CA$449"].map(cardOf)).toEqual(packCards.map(([name]) => name));
    expect(cardOf("/180 days")).toBe("Try it: 1 listing, 180 days");
    expect(screen.getAllByText("/365 days").map((suffix) => suffix.closest("section")!.querySelector("h3")!.textContent)).toEqual(["3 listings, 365 days", "Pro: 6 listings, 365 days"]);
    expect(screen.queryByText("paid once")).toBeNull();
    expect(cardOf("Best value")).toBe("3 listings, 365 days");
    expect(cardOf("One payment for one listing, with no subscription.")).toBe("Try it: 1 listing, 180 days");
    expect(cardOf("CA$83 per listing (save CA$48)")).toBe("3 listings, 365 days");
    expect(cardOf("CA$75 per listing (save CA$145)")).toBe("Pro: 6 listings, 365 days");
    for (const name of ["Add it to your listing", "Get 3 listings", "Get 6 listings"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("speaks the visitor's language on the pack cards", () => {
    renderPlanStep("fr", { plans, planDisplay: display, ...onSale });
    expect(cardBullets(document.body)[1]).toEqual(["3 inscriptions, 365 jours", ["Tout ce qu'offre une inscription, multiplié par trois", "Jusqu'à 3 inscriptions à la fois", "750 minutes vocales incluses"]]);
    expect(cardOf("Meilleure offre")).toBe("3 inscriptions, 365 jours");
    expect(screen.getAllByText("/365 jours")).toHaveLength(2);
    expect(screen.getAllByText("/180 jours")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Obtenir 3 inscriptions" })).toBeTruthy();
  });

  it("shows no card until the packs are on sale, and says the plans couldn't load, with Try again and no Free", () => {
    renderPlanStep("en", { plans, planDisplay: display });
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
    expect(screen.getByText("We couldn't load the plans. Please try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start free" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("draws a pack's card as a plan's, part for part, on the plan step and in the upgrade dialog", () => {
    // Each element's tag and classes, children in order, without the words.
    const skeleton = (element: Element): string => `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""}(${[...element.children].map(skeleton).join(",")})`;
    const step = renderPlanStep("en", { plans, planDisplay: withFree, ...onSale });
    expect(skeleton(cardOfName("Try it: 1 listing, 180 days"))).toBe(skeleton(cardOfName("Free")));
    step.unmount();
    renderDialog("en", plans, withFree, { onBuyPack: vi.fn(), packOffers, currentPlan: "prepaid" });
    // The dialog writes no /mo after Free's price, where a paid plan's and a pack's say what the price is for.
    const suffix = ",span.text-sm text-muted-foreground()";
    expect(skeleton(cardOfName("Try it: 1 listing, 180 days"))).toContain(suffix);
    expect(skeleton(cardOfName("Try it: 1 listing, 180 days")).replace(suffix, "")).toBe(skeleton(cardOfName("Free")));
  });

  it("gives the upgrade dialog the same cards, with no Free, each buying its pack", async () => {
    const onBuyPack = vi.fn();
    renderDialog("en", plans, display, { onBuyPack, packOffers });
    const dialog = screen.getByRole("dialog");
    expect(cardBullets(dialog)).toEqual(packCards);
    expect(within(dialog).getAllByText("/365 days")).toHaveLength(2);
    expect(within(dialog).getAllByText("/180 days")).toHaveLength(1);
    expect(cardOf("Best value")).toBe("3 listings, 365 days");
    await userEvent.click(within(dialog).getByRole("button", { name: "Get 3 listings" }));
    expect(onBuyPack).toHaveBeenCalledWith("listings_3_365");
  });
});

describe("the receptionist's replies to texts on the plan screens", () => {
  const plans = examplePlans();
  const words = (text: string) => ({ en: text, fr: `${text} (fr)`, es: `${text} (es)`, sr: `${text} (sr)` });
  /** The replies' bullet in a language's own words, for 150 or more. */
  const repliesBullet = (locale: SupportedLocale, amount: string) => ((localeResources[locale] as Record<string, Bundle>).common!.planDisplay.bullets.aiSmsSegments_other as string).replace("{{amount}}", amount);
  const pack = { code: "pack_500_180", names: { en: "500 minutes" }, minutes: 500, voiceSeconds: 30_000, days: 180, amountCents: 11_900, currency: "cad", smsSegments: 50, outboundCalls: 20, chatUnits: 50, aiSmsSegments: 300, knowledgeStorageBytes: 20_971_520, numbers: 1, receptionists: 1, checkoutAvailable: true };
  const packCheckout = { refusal: null, endsSubscription: null };

  it.each(locales)("names Starter's and Pro's replies before support on the built-in cards in %s, only where the deployment answers texts", (locale) => {
    const off = renderPlanStep(locale, { plans, planDisplay: null });
    const before = cardBullets(off.container);
    off.unmount();
    const { container } = renderPlanStep(locale, { plans, planDisplay: null, textRepliesEnabled: true });
    const after = cardBullets(container);
    // Free includes none and Enterprise's allowance is custom, so their cards stay as they were.
    expect(after[0]).toEqual(before[0]);
    expect(after[3]).toEqual(before[3]);
    for (const [index, amount] of [[1, "150"], [2, "500"]] as const) {
      const [name, bullets] = before[index]!;
      expect(after[index]).toEqual([name, [...bullets.slice(0, -1), repliesBullet(locale, amount), bullets.at(-1)!]]);
    }
  });

  it("gives the upgrade dialog's built-in cards the same line, and none where the deployment doesn't answer texts", () => {
    const off = renderDialog("en", plans, null);
    expect(screen.getByRole("dialog").textContent).not.toContain("AI reply SMS segments");
    off.unmount();
    renderDialog("en", plans, null, { textReplies: true });
    const cards = Object.fromEntries(cardBullets(screen.getByRole("dialog")));
    expect(cards.Starter!.slice(-2)).toEqual(["150 AI reply SMS segments", "Email support"]);
    expect(cards.Pro!.slice(-2)).toEqual(["500 AI reply SMS segments", "Priority email support"]);
    expect(cards.Free!.join()).not.toContain("AI reply");
  });

  it("shows a section's replies bullet only where the deployment answers texts", () => {
    const section: BillingDisplay = { plans: [{ plan: "pro", bullets: ["voiceMinutes", "aiSmsSegments"] }] };
    const off = renderPlanStep("en", { plans, planDisplay: section });
    expect(cardBullets(off.container)).toEqual([["Pro", ["500 voice minutes included\nThen CA$0.18/min"]]]);
    off.unmount();
    const { container } = renderPlanStep("en", { plans, planDisplay: section, textRepliesEnabled: true });
    expect(cardBullets(container)).toEqual([["Pro", ["500 voice minutes included\nThen CA$0.18/min", "500 AI reply SMS segments"]]]);
  });

  it("names a pack's replies on its built-in card where it gives some and the deployment answers texts", () => {
    const bulletsOf = (billing: Record<string, unknown>) => {
      const view = renderPlanStep("en", { plans, planDisplay: null, packCheckout, ...billing });
      const bullets = Object.fromEntries(cardBullets(view.container))["500 minutes"];
      view.unmount();
      return bullets;
    };
    const without = ["500 voice minutes included", "1 receptionist", "1 dedicated business number", "50 alert SMS segments", "20 transfer attempts"];
    expect(bulletsOf({ packOffers: [pack], textRepliesEnabled: true })).toEqual([...without.slice(0, 4), "300 AI reply SMS segments", without[4]]);
    expect(bulletsOf({ packOffers: [pack] })).toEqual(without);
    expect(bulletsOf({ packOffers: [{ ...pack, aiSmsSegments: 0 }], textRepliesEnabled: true })).toEqual(without);
  });

  it.each(locales)("adds a row of replies with no rate to the built-in comparison in %s, only where the deployment answers texts", (locale) => {
    const comparison = onboardingWords(locale).comparison;
    const off = renderPlanStep(locale, { plans, planDisplay: null });
    expect(within(screen.getByRole("table")).queryByText(comparison.features.aiSmsReplies)).toBeNull();
    off.unmount();
    renderPlanStep(locale, { plans, planDisplay: null, textRepliesEnabled: true });
    const row = within(screen.getByRole("table")).getByText(comparison.features.aiSmsReplies).closest("tr")!;
    // It follows the alert texts' row.
    expect(row.previousElementSibling!.textContent).toContain(comparison.features.alertSms);
    const included = (count: number) => (comparison.values.usage.aiSmsReplies.included_other as string).replace("{{count}}", String(count));
    expect(within(row).getAllByRole("cell").slice(1).map((cell) => cell.textContent)).toEqual([comparison.values.common.notIncluded, included(150), included(500), comparison.values.common.custom]);
  });

  it("drops a section's replies row where the deployment doesn't answer texts, and a group left with none", () => {
    const section: BillingDisplay = { comparison: [{ group: words("Texts"), rows: ["alertSmsSegments", "aiSmsSegments"] }, { group: words("Replies"), rows: ["aiSmsSegments"] }] };
    const rowLabels = () => within(screen.getByRole("table")).getAllByRole("row").map((row) => row.textContent);
    const off = renderPlanStep("en", { plans, planDisplay: section });
    expect(rowLabels().some((text) => text?.includes("AI reply SMS segments"))).toBe(false);
    expect(screen.queryByText("Replies")).toBeNull();
    off.unmount();
    renderPlanStep("en", { plans, planDisplay: section, textRepliesEnabled: true });
    const table = screen.getByRole("table");
    expect(within(table).getAllByText("AI reply SMS segments")).toHaveLength(2);
    expect(within(table).getByText("Replies")).toBeTruthy();
    const cells = within(within(table).getAllByText("AI reply SMS segments")[0]!.closest("tr")!).getAllByRole("cell").slice(1).map((cell) => cell.textContent);
    expect(cells).toEqual(["Not included", "150 included", "500 included", "Custom"]);
  });

  it("names the replies on RealInfoBot's single-listing card where its deployment answers texts", () => {
    const realInfoBot = brandPlanDisplay("realinfobot");
    const offers = resolveBillingPacks(billingProfileSchema.parse(realInfoBotFile)).map((entry) => ({ code: entry.code, names: entry.names, minutes: entry.voice_sec / 60, voiceSeconds: entry.voice_sec, days: entry.days, amountCents: entry.price.cents, currency: entry.price.currency, smsSegments: entry.sms_seg, outboundCalls: entry.calls_out, chatUnits: entry.chat_units, knowledgeStorageBytes: entry.kb_bytes, numbers: entry.numbers, receptionists: entry.receptionists, aiSmsSegments: entry.ai_sms_seg, checkoutAvailable: true }));
    renderPlanStep("en", { plans: brandPlanList("realinfobot"), planDisplay: realInfoBot, packOffers: offers, packCheckout, textRepliesEnabled: true });
    expect(cardBullets(document.body)[0]).toEqual(["Try it: 1 listing, 180 days", ["Your sign answers every inquiry, day or night", "250 voice minutes included", "1 dedicated business number", "1,000 AI reply SMS segments", "Active 180 days, then it expires"]]);
  });
});
