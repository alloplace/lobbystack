import { NextResponse } from "next/server";

import { listSchedulerConnections } from "@lobbystack/domain";
import { withOperatorTransaction } from "@/lib/api-helpers";
import { createDomainContext } from "@/lib/domain-context";
import { schedulerErrorResponse } from "@/lib/scheduler-dashboard";

export const dynamic = "force-dynamic";

/** GET /api/schedulers: the business's connected Cal.com and Calendly accounts, with the services that book in each. */
export async function GET(request: Request) {
  try {
    const { userId, businessId } = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
    return NextResponse.json({ connections: await listSchedulerConnections(createDomainContext(), { userId, businessId }) });
  } catch (error) {
    return schedulerErrorResponse(error);
  }
}
