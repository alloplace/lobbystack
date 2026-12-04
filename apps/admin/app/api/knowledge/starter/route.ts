import { NextResponse } from "next/server";
import { z } from "zod";

import { applyStarterKnowledge, getStarterKnowledge, isStarterKnowledgeEnabled, removeStarterKnowledge } from "@lobbystack/domain";
import { asApiResponse, jsonError, parseBody, requireOperatorBusiness } from "@/lib/api-helpers";
import { createDomainContext } from "@/lib/domain-context";

export const dynamic = "force-dynamic";

// The Knowledge page's starter knowledge card (docs/features/starter-knowledge.md).
// GET shows the business's industry and its live load to anyone on the team.
// POST adds an industry's starter knowledge, changes the industry, or tries a
// failed load again; DELETE removes it, keeping what the owner changed. Owners
// and admins. All of it answers 404 while STARTER_KNOWLEDGE_ENABLED is off.

const starterRequest = z.object({
  industry: z.string("industry is an industry's key, such as plumbing.").trim().min(1).max(64),
});

const switchedOff = () => jsonError("Not found.", 404, "not_found");

export async function GET(request: Request) {
  try {
    if (!isStarterKnowledgeEnabled()) return switchedOff();
    const { session, businessId } = await requireOperatorBusiness(request);
    return NextResponse.json(await getStarterKnowledge(createDomainContext(), { userId: session.user.id, businessId }));
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request) {
  try {
    if (!isStarterKnowledgeEnabled()) return switchedOff();
    const { session, businessId } = await requireOperatorBusiness(request);
    const { industry } = await parseBody(request, starterRequest);
    return NextResponse.json(await applyStarterKnowledge(createDomainContext(), { userId: session.user.id, businessId, industry, origin: "knowledge_page" }), { status: 202 });
  } catch (error) { return asApiResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    if (!isStarterKnowledgeEnabled()) return switchedOff();
    const { session, businessId } = await requireOperatorBusiness(request);
    return NextResponse.json(await removeStarterKnowledge(createDomainContext(), { userId: session.user.id, businessId }));
  } catch (error) { return asApiResponse(error); }
}
