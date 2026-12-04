import { NextResponse } from "next/server";

import { isStarterKnowledgeEnabled, markStarterKnowledgeReviewed } from "@lobbystack/domain";
import { asApiResponse, jsonError, requireOperatorBusiness } from "@/lib/api-helpers";
import { createDomainContext } from "@/lib/domain-context";

export const dynamic = "force-dynamic";

/** Records that an owner or admin checked the starter knowledge, which ends the card's request to review it. */
export async function POST(request: Request) {
  try {
    if (!isStarterKnowledgeEnabled()) return jsonError("Not found.", 404, "not_found");
    const { session, businessId } = await requireOperatorBusiness(request);
    return NextResponse.json(await markStarterKnowledgeReviewed(createDomainContext(), { userId: session.user.id, businessId }));
  } catch (error) { return asApiResponse(error); }
}
