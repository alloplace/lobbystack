import { deploymentPlanDisplay } from "@lobbystack/domain";

import { OnboardingPlanSurface } from "@/components/onboarding-plan-surface";
import { requireOnboardingStage } from "@/lib/onboarding-route";
import { offersFree } from "@/lib/plan-display";

// Whether the step offers Free comes from the brand's billing.json as the build carries it, so the step knows it
// even when the plans can't load.
export default async function OnboardingPlanPage() { await requireOnboardingStage("/onboarding/plan"); return <OnboardingPlanSurface freeOffered={offersFree(deploymentPlanDisplay())} />; }
