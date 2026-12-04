// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STARTER_INDUSTRIES } from "@lobbystack/starter-knowledge/catalog";

import { OnboardingIndustrySurface } from "./onboarding-industry-surface";
import { starterIndustryIcons } from "./starter-industry-grid";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

const route = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() } }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
const language = vi.hoisted(() => ({ current: "en" }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("next/navigation", () => ({ useRouter: () => route.router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { resolvedLanguage: language.current }, t: (key: string) => key }) }));

const referral = vi.hoisted(() => ({ code: null as string | null }));
vi.mock("@/lib/affiliate-referral", () => ({ getStoredAffiliateReferralCode: () => referral.code, clearAffiliateReferralCode: vi.fn() }));

const clients: QueryClient[] = [];
beforeEach(() => {
  telemetryRef.current = createRecordedBrowserTelemetry();
  route.router.push.mockReset();
  route.router.refresh.mockReset();
  referral.code = null;
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); language.current = "en"; });

function setup(answer: () => Response = () => Response.json({ ok: true, stage: "complete" }), offered?: readonly string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [{ businessId: "business", name: "Harbour Strata", active: true }] });
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal("fetch", fetchMock);
  render(<QueryClientProvider client={client}><OnboardingIndustrySurface offered={offered} /></QueryClientProvider>);
  return fetchMock;
}

/** The body of the step's one request, which finishes onboarding. */
function sent(fetchMock: ReturnType<typeof setup>) {
  const call = fetchMock.mock.calls.find(([url]) => String(url) === "/api/onboarding/industry?businessId=business");
  expect(call?.[1]?.method).toBe("POST");
  return JSON.parse(String(call?.[1]?.body));
}

const industryButtons = () => screen.getAllByRole("button", { pressed: false }).concat(screen.queryAllByRole("button", { pressed: true })).filter((button) => button.hasAttribute("aria-pressed"));
/** What a screen reader says for a card: the industry's name, which its aria-labelledby points to, and the line under it, its description. */
const cardName = (button: Element | null | undefined) => document.getElementById(button?.getAttribute("aria-labelledby") ?? "")?.textContent;
const cardSummary = (button: Element | null | undefined) => document.getElementById(button?.getAttribute("aria-describedby") ?? "")?.textContent;
const industry = (key: string) => STARTER_INDUSTRIES.find((candidate) => candidate.key === key)!;

describe("onboarding's industry step", () => {
  it("lists every industry in one grid, strata property management first and other local business last", async () => {
    setup();
    await screen.findByRole("button", { name: "Strata property management" });
    const cards = industryButtons();
    expect(cards).toHaveLength(STARTER_INDUSTRIES.length);
    expect(cardName(cards[0])).toBe("Strata property management");
    expect(cardName(cards.at(-1))).toBe("Other local business");
    // One grid, with no group headings between the cards, which left a hole beside a group's odd card.
    expect(new Set(cards.map((card) => card.parentElement)).size).toBe(1);
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
    expect(screen.queryAllByRole("region")).toHaveLength(0);
  });

  it("puts the real estate industries right after property management, the brokerage before the agent", async () => {
    setup();
    await screen.findByRole("button", { name: "Strata property management" });
    expect(industryButtons().slice(0, 4).map(cardName)).toEqual(["Strata property management", "Property management (rentals)", "Real estate brokerage", "Real estate agent"]);
  });

  it("fills every row with two cards, the odd card out taking the whole row", async () => {
    const wholeRow = (card: Element) => card.className.split(" ").includes("sm:col-span-2");
    setup();
    await screen.findByRole("button", { name: "Strata property management" });
    // Every industry: when there's an odd number of them, other local business, the last, takes the whole row.
    expect(industryButtons().filter(wholeRow).map(cardName)).toEqual(STARTER_INDUSTRIES.length % 2 ? ["Other local business"] : []);
    cleanup();
    setup(undefined, ["plumbing", "strata_management", "real_estate_agent"]);
    await screen.findByRole("button", { name: "Plumbing" });
    expect(industryButtons().map((card) => [cardName(card), wholeRow(card)])).toEqual([["Strata property management", false], ["Real estate agent", false], ["Plumbing", true]]);
    cleanup();
    setup(undefined, ["real_estate_agent", "real_estate_brokerage"]);
    await screen.findByRole("button", { name: "Real estate agent" });
    expect(industryButtons().filter(wholeRow)).toEqual([]);
  });

  it("says under each industry's name what its starter knowledge covers, as the card's description", async () => {
    setup();
    const strata = await screen.findByRole("button", { name: "Strata property management" });
    expect(cardSummary(strata)).toBe(industry("strata_management").summaries.en);
    for (const button of industryButtons()) {
      const listed = STARTER_INDUSTRIES.find((candidate) => candidate.names.en === cardName(button));
      expect(cardSummary(button), cardName(button) ?? "").toBe(listed?.summaries.en);
      // The name alone is the button's name, so the line under it isn't read as part of it.
      expect(button.textContent).toBe(`${listed?.names.en}${listed?.summaries.en}`);
    }
  });

  it("shows only the industries the deployment offers, in its order", async () => {
    const fetchMock = setup(undefined, ["real_estate_agent", "real_estate_brokerage"]);
    await screen.findByRole("button", { name: "Real estate agent" });
    expect(industryButtons().map(cardName)).toEqual(["Real estate agent", "Real estate brokerage"]);
    expect(screen.queryByRole("button", { name: "Strata property management" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Real estate brokerage" }));
    await userEvent.click(screen.getByRole("button", { name: "industry.finish" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/"));
    expect(sent(fetchMock)).toMatchObject({ industry: "real_estate_brokerage", starterKnowledge: true });
  });

  it("finishes with the industry picked and its starter answers, and opens the dashboard", async () => {
    referral.code = "FRIEND";
    const fetchMock = setup();
    const finish = await screen.findByRole("button", { name: "industry.finish" });
    expect(finish).toHaveProperty("disabled", true);
    await userEvent.click(screen.getByRole("button", { name: "Strata property management" }));
    expect(screen.getByRole("button", { name: "Strata property management" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(finish);
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/"));
    expect(sent(fetchMock)).toEqual({ industry: "strata_management", starterKnowledge: true, referralCode: "FRIEND" });
    telemetryRef.current!.expectEvent("web.onboarding.industry_selected", { businessId: "business", industry: "strata_management" });
    expect(telemetryRef.current!.events.some((event) => event.name === "web.onboarding.attribution_submitted")).toBe(false);
  });

  it("lets the owner keep the industry but leave its starter answers out", async () => {
    const fetchMock = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Strata property management" }));
    const starter = screen.getByRole("checkbox", { name: "industry.starterKnowledge" });
    expect(starter.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(starter);
    expect(starter.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: "industry.finish" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/"));
    expect(sent(fetchMock)).toMatchObject({ industry: "strata_management", starterKnowledge: false });
  });

  it("skips without an industry", async () => {
    const fetchMock = setup();
    await userEvent.click(await screen.findByRole("button", { name: "industry.skip" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/"));
    expect(sent(fetchMock)).toEqual({ industry: null, starterKnowledge: false, referralCode: null });
    telemetryRef.current!.expectEvent("web.onboarding.industry_skipped", { businessId: "business" });
    expect(telemetryRef.current!.events.some((event) => event.name === "web.onboarding.industry_selected")).toBe(false);
  });

  it("doesn't ask how they heard about the product, and sends no answer to it", async () => {
    const fetchMock = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Other local business" }));
    // The cards, the starter answers checkbox, Finish and Skip are all there is to answer.
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.querySelector("select")).toBeNull();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "industry.finish" }));
    await waitFor(() => expect(route.router.push).toHaveBeenCalledWith("/"));
    expect(Object.keys(sent(fetchMock)).sort()).toEqual(["industry", "referralCode", "starterKnowledge"]);
    expect(telemetryRef.current!.events.some((event) => event.name === "web.onboarding.attribution_submitted")).toBe(false);
  });

  it("gives the starter answers card the width of the cards above it, and keeps Finish and Skip in the narrower column", async () => {
    setup();
    const card = (await screen.findByRole("checkbox", { name: "industry.starterKnowledge" })).closest<HTMLElement>("[data-slot=surface]")!;
    const grid = industryButtons()[0]!.parentElement!;
    // The card sits beside the grid in the step's own column, so it is as wide as the two columns of cards.
    expect(card.parentElement).toBe(grid.parentElement);
    expect(card.closest("[class*='max-w-']")).toBeNull();
    // Its hint is the checkbox's description, as each industry's line is its card's.
    expect(within(card).getByRole("checkbox").getAttribute("aria-describedby")).toBe(within(card).getByText("industry.starterKnowledgeHint").id);
    const narrow = screen.getByRole("button", { name: "industry.finish" }).parentElement!;
    expect(narrow.className).toContain("max-w-xl");
    expect(narrow.contains(screen.getByRole("button", { name: "industry.skip" }))).toBe(true);
    expect(narrow.contains(card)).toBe(false);
  });

  it("picks an industry from the keyboard", async () => {
    setup();
    await screen.findByRole("button", { name: "Strata property management" });
    await userEvent.tab();
    expect(cardName(document.activeElement)).toBe("Strata property management");
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Strata property management" }).getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["fr", "Gestion de copropriétés (strata)"],
    ["es", "Administración de condominios (strata)"],
    ["sr", "Upravljanje stambenim zajednicama (strata)"],
    ["en", "Strata property management"],
  ] as const)("names and describes the industries in the interface's language: %s", async (locale, name) => {
    language.current = locale;
    setup();
    await screen.findAllByRole("button", { pressed: false });
    const first = industryButtons()[0];
    expect(cardName(first)).toBe(name);
    expect(cardSummary(first)).toBe(industry("strata_management").summaries[locale]);
  });

  it("shows the server's refusal and stays on the step", async () => {
    setup(() => Response.json({ error: "Attribution cannot be submitted at this onboarding stage." }, { status: 409 }));
    await userEvent.click(await screen.findByRole("button", { name: "Strata property management" }));
    await userEvent.click(screen.getByRole("button", { name: "industry.finish" }));
    expect(await screen.findByText("Attribution cannot be submitted at this onboarding stage.")).toBeTruthy();
    expect(route.router.push).not.toHaveBeenCalled();
  });
});

describe("the industry grid's icons", () => {
  it("has an icon for every industry", () => {
    for (const industry of STARTER_INDUSTRIES) expect(starterIndustryIcons[industry.icon], industry.key).toBeTruthy();
  });
});
