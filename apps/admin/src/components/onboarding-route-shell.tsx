"use client";

import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { requestJson } from "@/lib/request-json";
import { useActiveBusiness, type Business } from "@/hooks/use-active-business";
import { useSignOut } from "@/hooks/use-sign-out";
import { useSwitchBusiness } from "@/hooks/use-switch-business";
import { NestedPageSurfaceProvider } from "@/components/page-surface";
import { ReplacementOnboardingShell } from "@/components/replacement-onboarding-shell";
import { onboardingReachedStep, onboardingRoutes, onboardingStepPaths } from "@/lib/onboarding-steps";

/**
 * The business to open the All businesses page under, from a step of the
 * setup. The page is part of the dashboard, and a business still in its setup
 * has none, so the way there goes through one that has finished: the active
 * one when a new business is only being added, else the account's own first
 * business, else any other. An account with one business has no such page to
 * go to, and one with no finished business has no dashboard yet.
 */
export function businessForAllBusinesses(businesses: readonly Business[] | undefined, active: Business | undefined): Business | undefined {
  if (!businesses || businesses.length < 2) return undefined;
  const finished = (business: Business | undefined) => business?.onboardingStage === "complete";
  if (active && finished(active)) return active;
  return businesses.find((business) => business.isAccountRoot && finished(business)) ?? businesses.find(finished);
}

/**
 * The frame of every onboarding step: its title, the words under it and the
 * dots. planStep says whether this deployment's onboarding has a plan step
 * (the server's onboardingHasPlanStep): with one, the plan is the third of
 * eight dots; without one there are seven.
 */
export function OnboardingRouteShell({ children, planStep }: { children: React.ReactNode; planStep: boolean }) {
  const pathname = usePathname();
  const { t } = useTranslation(["onboarding", "common"]);
  const signOut = useSignOut();
  const { switchBusiness, switchingTo } = useSwitchBusiness();
  const routes = onboardingRoutes(planStep);
  const route = routes[pathname] ?? routes["/onboarding/business"]!;
  const showDescription = !["number", "plan", "attribution"].includes(route.key);
  const { business, businesses } = useActiveBusiness();
  const stage = business?.onboardingStage;
  const through = businessForAllBusinesses(businesses.data?.businesses, business);
  // The setup has its own document, so the page is loaded afresh rather than moved to inside the app.
  const openAllBusinesses = () => {
    if (!through || switchingTo) return;
    switchBusiness(through.businessId, { path: "/businesses", reload: true }).catch(() => toast.error(t("common:errors.unexpected")));
  };
  const phones = useQuery({ queryKey: ["onboarding-primary-number", business?.businessId], enabled: route.key === "number" && Boolean(business), queryFn: () => requestJson<{ phoneNumbers: Array<{ id: string; e164: string; reclaimScheduledAt: string | null }> }>(`/api/phone-numbers?businessId=${encodeURIComponent(business!.businessId)}`) });
  const hasPrimaryNumber = Boolean(phones.data?.phoneNumbers.some(number => !number.reclaimScheduledAt));
  const selectedNumber = route.key === "number" && hasPrimaryNumber && ["attribution", "complete"].includes(stage ?? "");
  const navigableUntil = onboardingReachedStep(stage, planStep);
  // The industry step names the business, once it has loaded.
  const title = selectedNumber ? t("number.selectedTitle") : route.key === "industry" ? (business?.name ? t("industry.title", { name: business.name }) : t("industry.titleWithoutName")) : t(`${route.key}.title`);
  return (
    <ReplacementOnboardingShell
      description={showDescription ? t(`${route.key}.description`) : ""}
      onAllBusinesses={through ? openAllBusinesses : undefined}
      onSignOut={() => void signOut()}
      progress={{ current: route.step, ...(navigableUntil === undefined ? {} : { navigableUntil }), paths: onboardingStepPaths(planStep) }}
      title={title}
      width={route.key === "number" && (!phones.data || hasPrimaryNumber) ? "md" : route.width}
    >
      <NestedPageSurfaceProvider>{children}</NestedPageSurfaceProvider>
    </ReplacementOnboardingShell>
  );
}
