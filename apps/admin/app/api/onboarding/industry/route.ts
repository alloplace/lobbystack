import { NextResponse } from "next/server";
import { z } from "zod";

import { isStarterKnowledgeEnabled, submitOnboardingIndustry } from "@lobbystack/domain";
import { asApiResponse, jsonError, parseBody, requireOperatorBusiness } from "@/lib/api-helpers";
import { createDomainContext } from "@/lib/domain-context";

export const dynamic = "force-dynamic";

// Onboarding's last step where STARTER_KNOWLEDGE_ENABLED is on: the industry
// picked (null for Skip) and whether to add its starter answers. Finishes
// onboarding as the attribution step does, without that step's "How did you
// hear about us?" answer, which this step doesn't ask. A page loaded before
// the question went may still send `source`; it is left out, not refused.
const industryStep = z.object({
  industry: z.string("industry is an industry's key, or null to skip.").trim().min(1).max(64).nullable(),
  starterKnowledge: z.boolean("starterKnowledge is true or false.").optional(),
  referralCode: z.string().trim().max(200).nullish(),
});

export async function POST(request: Request) {
  try {
    if (!isStarterKnowledgeEnabled()) return jsonError("Not found.", 404, "not_found");
    const { session, businessId } = await requireOperatorBusiness(request);
    const body = await parseBody(request, industryStep);
    const result = await submitOnboardingIndustry(createDomainContext(), {
      userId: session.user.id,
      businessId,
      industry: body.industry,
      starterKnowledge: body.starterKnowledge ?? true,
      referralCode: body.referralCode ?? null,
    });
    return NextResponse.json({ ok: true, stage: "complete", ...result });
  } catch (error) {
    return asApiResponse(error);
  }
}
