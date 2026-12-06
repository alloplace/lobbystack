// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { BrandSignInPage } from "@lobbystack/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthShell, brandScopeStyle } from "./auth-shell";

const state = vi.hoisted(() => ({
  language: "en",
  branding: { appName: "Northwind Clinics", logoUrl: null as string | null, ready: true },
  page: { panel: "accent", headline: null, tagline: null, description: null, points: null } as BrandSignInPage,
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/login" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: state.language, resolvedLanguage: state.language } }) }));
vi.mock("@/components/branding-provider", () => ({ useBranding: () => ({ ...state.branding, setBranding: () => undefined }) }));
vi.mock("@lobbystack/shared", async (importOriginal) => {
  const shared = await importOriginal<typeof import("@lobbystack/shared")>();
  return { ...shared, currentBrand: () => ({ ...shared.currentBrand(), signInPage: state.page }) };
});

const words = (en: string, fr: string) => ({ en, fr, es: `${en} (es)`, sr: `${en} (sr)` });
const point = (en: string, fr: string) => ({ icon: null, title: null, text: words(en, fr) });
const panel = () => document.querySelector("section.auth-brand-panel") as HTMLElement;
// Lucide names each icon in its class, as lucide-clock-3 for Clock3.
const pointIcons = () => [...panel().querySelectorAll("li svg")].map((icon) => [...icon.classList].find((name) => name.startsWith("lucide-")));

afterEach(() => {
  cleanup();
  state.language = "en";
  state.branding = { appName: "Northwind Clinics", logoUrl: null, ready: true };
  state.page = { panel: "accent", headline: null, tagline: null, description: null, points: null };
});

describe("AuthShell", () => {
  it("shows the form's title beside the brand's panel, with the shared words when the brand file has none", () => {
    render(<AuthShell description="Sign in to continue." title="Welcome back"><button type="submit">Sign in</button></AuthShell>);
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back" })).toBeTruthy();
    expect(screen.getByText("Sign in to continue.")).toBeTruthy();
    const brand = within(panel());
    expect(brand.getByText("panel.headline")).toBeTruthy();
    expect(brand.getByText("panel.description")).toBeTruthy();
    expect(brand.getByText("panel.points.book")).toBeTruthy();
    expect(pointIcons()).toEqual(["lucide-clock-3", "lucide-book-open-text", "lucide-calendar-check"]);
    // No example call: the panel is the words alone, with no tagline, which the shared words don't have.
    expect(panel().querySelector("figure")).toBeNull();
    expect(panel().classList.contains("dark")).toBe(false);
  });

  it("shows the brand's name with its first letter on the tile when it has no logo, and its logo when it has one", () => {
    const { unmount } = render(<AuthShell title="Welcome back" />);
    const lockup = screen.getByLabelText("Northwind Clinics");
    expect(within(lockup).getByText("N")).toBeTruthy();
    expect(lockup.querySelector("img")).toBeNull();
    unmount();
    state.branding = { appName: "Northwind Clinics", logoUrl: "/brand/northwind/logo.svg?v=1", ready: true };
    render(<AuthShell title="Welcome back" />);
    expect(screen.getByLabelText("Northwind Clinics").querySelector("img")?.getAttribute("src")).toBe("/brand/northwind/logo.svg?v=1");
  });

  it("holds the name's place until a prerendered page knows it", () => {
    state.branding = { appName: "LobbyStack", logoUrl: null, ready: false };
    render(<AuthShell title="Welcome back" />);
    expect(screen.queryByLabelText("LobbyStack")).toBeNull();
  });

  it("shows a brand's own words in the reader's language and a dark panel", () => {
    state.language = "fr";
    state.page = {
      panel: "dark",
      headline: words("The AI receptionist for real estate agents.", "La réceptionniste IA des courtiers immobiliers."),
      tagline: null,
      description: null,
      points: [point("Answers calls", "Répond aux appels"), point("Learns each listing", "Apprend chaque propriété"), point("Books showings", "Planifie les visites")],
    };
    render(<AuthShell title="Bon retour" />);
    const brand = within(panel());
    expect(brand.getByText("La réceptionniste IA des courtiers immobiliers.")).toBeTruthy();
    // A part the brand leaves out keeps the shared words.
    expect(brand.getByText("panel.description")).toBeTruthy();
    expect(brand.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Répond aux appels", "Apprend chaque propriété", "Planifie les visites"]);
    // Points that name no icon get the one their place gives.
    expect(pointIcons()).toEqual(["lucide-clock-3", "lucide-book-open-text", "lucide-calendar-check"]);
    expect(panel().classList.contains("dark")).toBe(true);
  });

  it("shows a brand's tagline under the headline, and each point's own icon with its title in bold", () => {
    state.page = {
      panel: "accent",
      headline: words("Make your sign come to life.", "Donnez vie à votre pancarte."),
      tagline: words("One sign. One property. One voice.", "Une pancarte. Une propriété. Une voix."),
      description: words("Buyers scan or call your sign.", "Les acheteurs scannent votre pancarte."),
      points: [
        { icon: "clock", title: words("Answer 24/7.", "Répondez 24/7."), text: words("Never miss the person at your sign.", "Ne manquez jamais la personne devant votre pancarte.") },
        { icon: "globe", title: words("Speak their language.", "Parlez leur langue."), text: words("Callers ask in theirs. You get it in yours.", "Les appelants posent leurs questions dans la leur.") },
        { icon: "bell", title: null, text: words("Every inquiry, straight to your phone.", "Chaque demande, sur votre téléphone.") },
      ],
    };
    const { unmount } = render(<AuthShell title="Welcome back" />);
    const brand = within(panel());
    const headline = brand.getByText("Make your sign come to life.");
    const tagline = brand.getByText("One sign. One property. One voice.");
    expect(headline.nextElementSibling).toBe(tagline);
    expect(tagline.nextElementSibling).toBe(brand.getByText("Buyers scan or call your sign."));
    expect(brand.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Answer 24/7. Never miss the person at your sign.",
      "Speak their language. Callers ask in theirs. You get it in yours.",
      "Every inquiry, straight to your phone.",
    ]);
    expect(brand.getByText("Answer 24/7.").classList.contains("font-semibold")).toBe(true);
    expect(brand.getByText("Every inquiry, straight to your phone.").classList.contains("font-medium")).toBe(true);
    expect(pointIcons()).toEqual(["lucide-clock-3", "lucide-globe", "lucide-bell-ring"]);
    unmount();
    state.language = "fr";
    render(<AuthShell title="Bon retour" />);
    expect(within(panel()).getByText("Une pancarte. Une propriété. Une voix.")).toBeTruthy();
    expect(within(panel()).getAllByRole("listitem")[0]!.textContent).toBe("Répondez 24/7. Ne manquez jamais la personne devant votre pancarte.");
  });

  it("shows a spinner in place of the form while the session is checked", () => {
    render(<AuthShell pending="Checking your session" />);
    expect(screen.getByRole("status").textContent).toBe("Checking your session");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(within(panel()).getByText("panel.headline")).toBeTruthy();
  });

  it("puts a note above the title, the progress dots under the form, and a page's own legal footer", () => {
    render(<AuthShell eyebrow="Requested by app.example.com" legalFooter={<p>By continuing you agree.</p>} progress={{ current: 1, total: 8 }} title="Allow access?" />);
    expect(screen.getByText("Requested by app.example.com")).toBeTruthy();
    expect(screen.getByLabelText("Onboarding step 1, current step").getAttribute("aria-current")).toBe("step");
    expect(screen.getAllByRole("img", { name: /^Onboarding step \d$/ })).toHaveLength(7);
    expect(screen.getByText("By continuing you agree.")).toBeTruthy();
    expect(screen.queryByText("shell.terms")).toBeNull();
  });
});

describe("brandScopeStyle", () => {
  it("sets the accent as text and lines only on the page where it contrasts enough", () => {
    expect(brandScopeStyle({ accent: "#ffd100", onAccent: "#000000", text: { light: null, dark: "#ffd100" }, line: { light: null, dark: "#ffd100" } })).toEqual({
      "--brand": "#ffd100",
      "--brand-foreground": "#000000",
      "--brand-text-dark": "#ffd100",
      "--brand-line-dark": "#ffd100",
    });
  });
});
