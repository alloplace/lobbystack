// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { onboardingStepPaths } from "@/lib/onboarding-steps";
import { ReplacementOnboardingShell as OnboardingShell } from "./replacement-onboarding-shell";
afterEach(cleanup);

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "en", resolvedLanguage: "en" },
    t: (key: string) => key,
  }),
}));

function renderShell(progress: { current: number; navigableUntil?: number }, planStep = true) {
  return render(
      <OnboardingShell progress={{ ...progress, paths: onboardingStepPaths(planStep) }} title="Step title">
        <div>Step body</div>
      </OnboardingShell>
,
  );
}

describe("OnboardingShell", () => {
  it("renders the eight-step progress, with the plan right after the name", () => {
    renderShell({ current: 8, navigableUntil: 8 });

    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByRole("navigation", { name: "Onboarding progress: step 8 of 8" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 2" }).getAttribute("href"),
    ).toBe("/onboarding/business");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 3" }).getAttribute("href"),
    ).toBe("/onboarding/plan");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 4" }).getAttribute("href"),
    ).toBe("/onboarding/website");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 6" }).getAttribute("href"),
    ).toBe("/onboarding/greeting");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 7" }).getAttribute("href"),
    ).toBe("/onboarding/number");
    // Sign-up has no page to go back to, and the step shown is no link.
    expect(screen.queryByRole("link", { name: "Go to onboarding step 1" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to onboarding step 8" })).toBeNull();
  });

  it("routes every reached step while revisiting earlier steps", () => {
    renderShell({ current: 4, navigableUntil: 8 });

    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 3" }).getAttribute("href"),
    ).toBe("/onboarding/plan");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 8" }).getAttribute("href"),
    ).toBe("/onboarding/attribution");
  });

  it("does not link to steps beyond the current navigable stage", () => {
    // On the plan step, with the name behind it and the website still ahead.
    renderShell({ current: 3, navigableUntil: 3 });

    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 2" }).getAttribute("href"),
    ).toBe("/onboarding/business");
    expect(screen.queryByRole("link", { name: "Go to onboarding step 4" })).toBeNull();
  });

  it("renders seven steps and no plan step where the deployment takes no payments", () => {
    renderShell({ current: 7, navigableUntil: 7 }, false);

    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByRole("navigation", { name: "Onboarding progress: step 7 of 7" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 3" }).getAttribute("href"),
    ).toBe("/onboarding/website");
    expect(
      screen.getByRole("link", { name: "Go to onboarding step 6" }).getAttribute("href"),
    ).toBe("/onboarding/number");
    expect(screen.queryAllByRole("link").map((link) => link.getAttribute("href"))).not.toContain("/onboarding/plan");
  });
});

describe("the buttons at the top right of a step", () => {
  const shell = (handlers: { onSignOut?: () => void; onAllBusinesses?: (() => void) | undefined }) => render(<OnboardingShell title="Step title" {...handlers}><div>Step body</div></OnboardingShell>);

  it("offers the way back to the account's other businesses before Sign out", async () => {
    const onAllBusinesses = vi.fn();
    const onSignOut = vi.fn();
    shell({ onAllBusinesses, onSignOut });

    expect(screen.getAllByRole("button").slice(0, 2).map((button) => button.textContent)).toEqual(["shell.allBusinesses", "shell.signOut"]);
    await userEvent.click(screen.getByRole("button", { name: "shell.allBusinesses" }));
    expect(onAllBusinesses).toHaveBeenCalledOnce();
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("leaves it out for an account with nowhere else to go", () => {
    shell({ onSignOut: vi.fn(), onAllBusinesses: undefined });

    expect(screen.queryByRole("button", { name: "shell.allBusinesses" })).toBeNull();
    expect(screen.getByRole("button", { name: "shell.signOut" })).toBeTruthy();
  });
});
