// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnboardingBusinessSurface } from "./onboarding-business-surface";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";
const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
const pendingAnalytics = vi.hoisted(() => ({ record: vi.fn() }));
const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("@/lib/onboarding-analytics", () => ({ recordPendingOnboardingBusiness: pendingAnalytics.record }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key, i18n: { language: "en", resolvedLanguage: "en" } }) }));
const clients: QueryClient[] = [];
const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
/** The time zone the browser reports, which the step guesses the country from. */
function browserTimeZone(timeZone: string) {
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) { return { ...realResolvedOptions.call(this), timeZone }; });
}
/** The business name's field: its label ends with the drawn asterisk, which a screen reader skips. */
const nameInput = () => screen.getByRole("textbox", { name: "businessName.label" });
beforeEach(() => { telemetryRef.current = createRecordedBrowserTelemetry(); browserTimeZone("America/Vancouver"); });
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); vi.restoreAllMocks(); });
describe("business creation onboarding", () => {
  it("waits for the created workspace to be refreshed before continuing", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    let refresh: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ businessId: "business" }) : new Promise<Response>(resolve => { refresh = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    await userEvent.type(nameInput(), "Acme");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(refresh).toBeTypeOf("function"));
    expect(router.push).not.toHaveBeenCalled();
    refresh!(Response.json({ businesses: [{ businessId: "business", name: "Acme", active: true }] }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(pendingAnalytics.record).toHaveBeenCalledWith("business");
    expect(telemetryRef.current!.events).toEqual([]);
  });

  it("opens the plan step after the name where the server says the new business starts there", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ businessId: "business", onboardingStage: "plan" })
      : Response.json({ businesses: [{ businessId: "business", name: "Acme", active: true, onboardingStage: "plan" }] }));
    vi.stubGlobal("fetch", fetchMock);
    // The page expects the website step here, and the server's answer wins.
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    await userEvent.type(nameInput(), "Acme");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it("warms the plan step where the deployment has one, and opens the website step when the server says so", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ businessId: "business", onboardingStage: "website" })
      : Response.json({ businesses: [{ businessId: "business", name: "Acme", active: true, onboardingStage: "website" }] }));
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
    await waitFor(() => expect(router.prefetch).toHaveBeenCalledWith("/onboarding/plan"));
    expect(router.prefetch).not.toHaveBeenCalledWith("/onboarding/website");
    await userEvent.type(nameInput(), "Acme");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/website"));
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it("opens the step the page expects when an older server's answer names none", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ businessId: "business" })
      : Response.json({ businesses: [{ businessId: "business", name: "Acme", active: true }] })));
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
    await userEvent.type(nameInput(), "Acme");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
  });

  it("asks for the plan step for an existing workspace, and opens the step the server answers with", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [{ businessId: "demo", name: "Climco", active: true }] });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/businesses") && !init?.method) return Response.json({ businesses: [{ businessId: "demo", name: "Climco HVAC", active: true }] });
      // A deployment without a plan step answers with the website step.
      return Response.json({ ok: true, stage: "website" });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    const input = nameInput();
    await waitFor(() => expect(input).toHaveProperty("value", "Climco"));
    await userEvent.clear(input);
    await userEvent.type(input, "Climco HVAC");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/website"));
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [url, init!.method, init!.body]);
    // The page drew no saved details here, so the step sends none of the fields it left untouched.
    expect(writes).toEqual([
      ["/api/businesses?businessId=demo", "PATCH", JSON.stringify({ name: "Climco HVAC" })],
      ["/api/onboarding/stage?businessId=demo", "POST", JSON.stringify({ to: "plan" })],
    ]);
    expect(telemetryRef.current!.events).toEqual([expect.objectContaining({ name: "web.onboarding.business_name_submitted" })]);
  });

  it("opens the plan step for an existing workspace, such as a claimed demo, where the deployment has one", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [{ businessId: "demo", name: "Climco", active: true, onboardingStage: "create_business" }] });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/businesses") && !init?.method) return Response.json({ businesses: [{ businessId: "demo", name: "Climco", active: true, onboardingStage: "plan" }] });
      return Response.json({ ok: true, stage: "plan" });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
    await waitFor(() => expect(nameInput()).toHaveProperty("value", "Climco"));
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url, init]) => [url, init!.body])).toEqual([
      ["/api/onboarding/stage?businessId=demo", JSON.stringify({ to: "plan" })],
    ]);
  });
});

describe("the owner's name and the address", () => {
  const postBody = (fetchMock: ReturnType<typeof vi.fn>) => JSON.parse(String((fetchMock.mock.calls as Array<[string, RequestInit | undefined]>).find(([, init]) => init?.method === "POST")?.[1]?.body));
  const newBusiness = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ businessId: "business", onboardingStage: "plan" })
      : Response.json({ businesses: [{ businessId: "business", name: "Acme", active: true, onboardingStage: "plan" }] }));
    vi.stubGlobal("fetch", fetchMock);
    return { client, fetchMock };
  };

  it("marks the name as the only field the step needs, and asks for the rest under it", async () => {
    const { client } = newBusiness();
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    expect(screen.getByTestId("required-note").textContent).toBe("businessName.requiredNote");
    expect(nameInput()).toHaveProperty("required", true);
    for (const label of ["businessName.ownerLabel", "businessName.streetLabel", "businessName.postalCodeLabel"]) {
      expect(screen.getByRole("textbox", { name: label })).toHaveProperty("required", false);
    }
    expect(screen.getByRole("group", { name: "businessName.addressLegend" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "businessName.countryLabel" })).toHaveProperty("required", false);
  });

  it("words the address as the first listing's, which buyers hear, where receptionists are listings", () => {
    const { client } = newBusiness();
    const { unmount } = render(<QueryClientProvider client={client}><OnboardingBusinessSurface listings /></QueryClientProvider>);
    expect(screen.getByRole("group", { name: "businessName.listingAddressLegend" })).toBeTruthy();
    expect(screen.getByText("businessName.listingAddressHint")).toBeTruthy();
    expect(screen.queryByText("businessName.addressHint")).toBeNull();
    unmount();
    // Elsewhere it's the business's address, private until the page is published.
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface listings={false} /></QueryClientProvider>);
    expect(screen.getByRole("group", { name: "businessName.addressLegend" })).toBeTruthy();
    expect(screen.getByText("businessName.addressHint")).toBeTruthy();
    expect(screen.queryByText("businessName.listingAddressHint")).toBeNull();
  });

  it("guesses the country from the browser's time zone and sends the details with a new business", async () => {
    browserTimeZone("Europe/London");
    const { client, fetchMock } = newBusiness();
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
    const country = screen.getByRole("combobox", { name: "businessName.countryLabel" });
    await waitFor(() => expect(country).toHaveProperty("value", "GB"));
    await userEvent.type(nameInput(), "Acme");
    await userEvent.type(screen.getByRole("textbox", { name: "businessName.ownerLabel" }), " Jordan Lee ");
    await userEvent.type(screen.getByRole("textbox", { name: "businessName.streetLabel" }), "10 Downing Street");
    await userEvent.type(screen.getByRole("textbox", { name: "businessName.postalCodeLabel" }), "SW1A 2AA");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
    expect(postBody(fetchMock)).toMatchObject({ name: "Acme", timezone: "Europe/London", ownerName: "Jordan Lee", address: { line1: "10 Downing Street", postalCode: "SW1A 2AA", countryCode: "GB" } });
    // No business yet, so nothing saved to ask the server for.
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("offers Canada when the time zone is in no country, and sends empty fields as empty", async () => {
    browserTimeZone("UTC");
    const { client, fetchMock } = newBusiness();
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    expect(screen.getByRole("combobox", { name: "businessName.countryLabel" })).toHaveProperty("value", "CA");
    await userEvent.type(nameInput(), "Acme");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(postBody(fetchMock)).toMatchObject({ ownerName: null, address: { line1: null, postalCode: null, countryCode: "CA" } });
  });

  it("keeps the country the owner picks", async () => {
    const { client, fetchMock } = newBusiness();
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    const country = screen.getByRole("combobox", { name: "businessName.countryLabel" });
    await userEvent.selectOptions(country, "US");
    await userEvent.type(nameInput(), "Acme");
    expect(country).toHaveProperty("value", "US");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(postBody(fetchMock).address).toEqual({ line1: null, postalCode: null, countryCode: "US" });
  });

  it("shows the details saved with an existing business, and sends what the owner changed with the name", async () => {
    browserTimeZone("Europe/London");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [{ businessId: "demo", name: "Climco", active: true }] });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => url.startsWith("/api/businesses") && !init?.method
      ? Response.json({ businesses: [{ businessId: "demo", name: "Climco", active: true }] })
      : Response.json({ ok: true, stage: "plan" }));
    vi.stubGlobal("fetch", fetchMock);
    const saved = { ownerName: "Jordan Lee", address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" } };
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep saved={saved} /></QueryClientProvider>);
    const owner = screen.getByRole("textbox", { name: "businessName.ownerLabel" });
    expect(owner).toHaveProperty("value", "Jordan Lee");
    expect(screen.getByRole("textbox", { name: "businessName.streetLabel" })).toHaveProperty("value", "418 Larkspur Street");
    expect(screen.getByRole("textbox", { name: "businessName.postalCodeLabel" })).toHaveProperty("value", "V5T 1A1");
    // The saved country stays, whatever the time zone says.
    await waitFor(() => expect(nameInput()).toHaveProperty("value", "Climco"));
    expect(screen.getByRole("combobox", { name: "businessName.countryLabel" })).toHaveProperty("value", "CA");
    await userEvent.clear(owner);
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ name: "Climco", ownerName: null, address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" } });
    expect(router.refresh).not.toHaveBeenCalled();
  });

  describe("back on the step after the business was made, drawn as it was before (no saved details)", () => {
    const existingBusiness = () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
      client.setQueryData(["businesses"], { businesses: [{ businessId: "demo", name: "Climco", active: true, onboardingStage: "plan" }] });
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => url.startsWith("/api/businesses") && !init?.method
        ? Response.json({ businesses: [{ businessId: "demo", name: "Climco", active: true, onboardingStage: "plan" }] })
        : Response.json({ ok: true, stage: "plan" }));
      vi.stubGlobal("fetch", fetchMock);
      return { client, fetchMock };
    };
    const patchBody = (fetchMock: ReturnType<typeof vi.fn>) => JSON.parse(String((fetchMock.mock.calls as Array<[string, RequestInit | undefined]>).find(([, init]) => init?.method === "PATCH")?.[1]?.body));
    const saved = { ownerName: "Jordan Lee", address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" } };

    it("asks the server once for the saved details, and Continue keeps them", async () => {
      const { client, fetchMock } = existingBusiness();
      render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
      await waitFor(() => expect(nameInput()).toHaveProperty("value", "Climco"));
      expect(router.refresh).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
      expect(patchBody(fetchMock)).toEqual({ name: "Climco" });
      expect(router.refresh).toHaveBeenCalledTimes(1);
    });

    it("shows the saved details when they arrive, keeping what the owner typed meanwhile, and sends them all", async () => {
      browserTimeZone("Europe/London");
      const { client, fetchMock } = existingBusiness();
      const { rerender } = render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
      const owner = screen.getByRole("textbox", { name: "businessName.ownerLabel" });
      await userEvent.type(owner, "Sam Roe");
      rerender(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep saved={saved} /></QueryClientProvider>);
      expect(owner).toHaveProperty("value", "Sam Roe");
      expect(screen.getByRole("textbox", { name: "businessName.streetLabel" })).toHaveProperty("value", "418 Larkspur Street");
      expect(screen.getByRole("textbox", { name: "businessName.postalCodeLabel" })).toHaveProperty("value", "V5T 1A1");
      // The saved country, not the one the time zone suggests.
      expect(screen.getByRole("combobox", { name: "businessName.countryLabel" })).toHaveProperty("value", "CA");
      await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
      expect(patchBody(fetchMock)).toEqual({ name: "Climco", ownerName: "Sam Roe", address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "CA" } });
    });

    it("sends only the part the owner typed before the saved details arrive", async () => {
      const { client, fetchMock } = existingBusiness();
      render(<QueryClientProvider client={client}><OnboardingBusinessSurface planStep /></QueryClientProvider>);
      await waitFor(() => expect(nameInput()).toHaveProperty("value", "Climco"));
      await userEvent.type(screen.getByRole("textbox", { name: "businessName.streetLabel" }), "500 Main Street");
      await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith("/onboarding/plan"));
      // The address goes as the step shows it, and the owner's name, untouched, stays as saved.
      expect(patchBody(fetchMock)).toEqual({ name: "Climco", address: { line1: "500 Main Street", postalCode: null, countryCode: "CA" } });
    });
  });

  it("says which detail to type again when the server refuses it, and keeps the step", async () => {
    const { client, fetchMock } = newBusiness();
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ error: "ownerName: Use plain text.", code: "invalid_business_details" }, { status: 400 })
      : Response.json({ businesses: [] }));
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface /></QueryClientProvider>);
    await userEvent.type(nameInput(), "Acme");
    await userEvent.type(screen.getByRole("textbox", { name: "businessName.ownerLabel" }), "Jordan Lee");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    expect(await screen.findByText("businessName.ownerNameInvalid")).toBeTruthy();
    expect(screen.queryByText("businessName.submitFailed")).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    // The field it refused is marked, names the message, and takes the focus; the others aren't marked.
    const owner = screen.getByRole("textbox", { name: "businessName.ownerLabel" });
    expect(owner.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(owner.getAttribute("aria-describedby")!.split(" ")[0]!)?.textContent).toBe("businessName.ownerNameInvalid");
    await waitFor(() => expect(document.activeElement).toBe(owner));
    expect(screen.getByRole("textbox", { name: "businessName.streetLabel" }).getAttribute("aria-invalid")).toBeNull();
  });

  it("starts empty for a new business, even with an existing one active", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: [{ businessId: "one", name: "One", active: true, role: "business_owner" }], businessLimit: { owned: 1, max: 3 } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ businessId: "two" })));
    const saved = { ownerName: "Jordan Lee", address: { line1: "418 Larkspur Street", postalCode: "V5T 1A1", countryCode: "US" } };
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface createNew saved={saved} /></QueryClientProvider>);
    expect(screen.getByRole("textbox", { name: "businessName.ownerLabel" })).toHaveProperty("value", "");
    expect(screen.getByRole("textbox", { name: "businessName.streetLabel" })).toHaveProperty("value", "");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "businessName.countryLabel" })).toHaveProperty("value", "CA"));
  });
});

describe("business limit", () => {
  const owned = [{ businessId: "one", name: "One", active: true, role: "business_owner" }, { businessId: "two", name: "Two", active: false, role: "business_owner" }];

  it("says the account owns the most businesses it may before a name is typed, and sends nothing", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: owned, businessLimit: { owned: 2, max: 2 } });
    const fetchMock = vi.fn(async () => Response.json({ businessId: "three" }));
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface createNew /></QueryClientProvider>);
    expect(screen.getByText('errors.tooManyBusinesses {"count":2}')).toBeTruthy();
    await userEvent.type(nameInput(), "Three");
    expect(screen.getByRole("button", { name: "businessName.continue" })).toHaveProperty("disabled", true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says a higher plan on one of the account's businesses would allow more, when one does", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: owned, businessLimit: { owned: 2, max: 2, upgrade: true } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ businessId: "three" })));
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface createNew /></QueryClientProvider>);
    expect(screen.getByText('errors.tooManyBusinessesUpgrade {"count":2}')).toBeTruthy();
    expect(screen.getByRole("button", { name: "businessName.continue" })).toHaveProperty("disabled", true);
  });

  it("says so when the server refuses a business another tab took the last place for, and reloads the count", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: owned, businessLimit: { owned: 2, max: 3 } });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
      ? Response.json({ error: "This account already owns 3 businesses, the most one account can own.", code: "business_limit" }, { status: 409 })
      : Response.json({ businesses: owned, businessLimit: { owned: 3, max: 3 } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface createNew /></QueryClientProvider>);
    await userEvent.type(nameInput(), "Three");
    await userEvent.click(screen.getByRole("button", { name: "businessName.continue" }));
    expect(await screen.findByText('errors.tooManyBusinesses {"count":3}')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "businessName.continue" })).toHaveProperty("disabled", true));
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("lets an account under its limit create a business", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); clients.push(client);
    client.setQueryData(["businesses"], { businesses: owned, businessLimit: { owned: 2, max: 3 } });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ businessId: "three" })));
    render(<QueryClientProvider client={client}><OnboardingBusinessSurface createNew /></QueryClientProvider>);
    expect(screen.queryByText(/errors\.tooManyBusinesses/)).toBeNull();
    await userEvent.type(nameInput(), "Three");
    expect(screen.getByRole("button", { name: "businessName.continue" })).toHaveProperty("disabled", false);
    // A new business has no saved details, whatever the active one has.
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
