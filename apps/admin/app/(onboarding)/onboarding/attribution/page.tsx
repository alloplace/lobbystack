import { redirect } from "next/navigation";

import { isStarterKnowledgeEnabled } from "@lobbystack/domain";
import { OnboardingAttributionSurface } from "@/components/onboarding-attribution-surface";
import { requireOnboardingStage } from "@/lib/onboarding-route";

export default async function OnboardingAttributionPage() {
  // Where industry starter knowledge is on, the industry step takes this one's place, on the same stored stage.
  if (isStarterKnowledgeEnabled()) redirect("/onboarding/industry");
  await requireOnboardingStage("/onboarding/attribution");
  return <OnboardingAttributionSurface />;
}
