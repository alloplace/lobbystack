import { NextResponse } from "next/server";

import { saveSchedulerLinks, schedulerLinkOptions } from "@lobbystack/domain";
import { jsonError, withOperatorTransaction } from "@/lib/api-helpers";
import { createSchedulerDomainContext } from "@/lib/domain-context";
import { parseBody } from "@/lib/request-input";
import { schedulerErrorResponse, schedulerLinksBody } from "@/lib/scheduler-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Params = { params: Promise<{ connectionId: string }> };

/**
 * The operator, an owner or admin, and the connection's id. Event types come
 * from the scheduler, so without its variables the domain refuses with
 * scheduler_unavailable; unlinking alone works either way.
 */
async function operator(request: Request, params: Params["params"]) {
  const { connectionId } = await params;
  if (!UUID.test(connectionId)) throw jsonError("Scheduler connection not found.", 404, "not_found");
  const { userId, businessId } = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
  return { userId, businessId, connectionId };
}

/** GET /api/schedulers/{connectionId}/links: the account's event types and the business's services, with each service's link. */
export async function GET(request: Request, { params }: Params) {
  try {
    return NextResponse.json(await schedulerLinkOptions(createSchedulerDomainContext(), await operator(request, params)));
  } catch (error) {
    return schedulerErrorResponse(error);
  }
}

/** PUT /api/schedulers/{connectionId}/links: links services to event types, or with a null event type books them in LobbyStack again. */
export async function PUT(request: Request, { params }: Params) {
  try {
    const target = await operator(request, params);
    const { links } = await parseBody(request, schedulerLinksBody);
    await saveSchedulerLinks(createSchedulerDomainContext(), { ...target, links });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return schedulerErrorResponse(error);
  }
}
