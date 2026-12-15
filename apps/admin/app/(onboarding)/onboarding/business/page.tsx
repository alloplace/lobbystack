import { redirect } from "next/navigation";

import { getBusinessDetails, onboardingHasPlanStep } from "@lobbystack/domain";
import { OnboardingBusinessSurface } from "@/components/onboarding-business-surface";
import { getAppDatabase } from "@/lib/api-helpers";
import { asksInitialBranding } from "@/lib/onboarding-branding";
import { requireOnboardingStage } from "@/lib/onboarding-route";

export default async function OnboardingBusinessPage({ searchParams }: { searchParams: Promise<{ create?: string }> }) {
  const params = await searchParams;
  const createNew = params.create === "true";
  const { userId, businessId } = await requireOnboardingStage("/onboarding/business", { allowCreate: createNew });
  // A fresh deployment's first owner names it before naming their business.
  if (businessId === null && await asksInitialBranding(userId)) redirect("/onboarding/brand");
  // Coming back to the step shows the owner's name and the address saved with the business.
  const saved = businessId !== null && !createNew ? await getBusinessDetails(getAppDatabase().db, { userId, businessId }) : null;
  return <OnboardingBusinessSurface createNew={createNew} planStep={onboardingHasPlanStep()} saved={saved} />;
}
