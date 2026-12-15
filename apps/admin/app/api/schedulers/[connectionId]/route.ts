import { NextResponse } from "next/server";

import { disconnectScheduler } from "@lobbystack/domain";
import { jsonError, withOperatorTransaction } from "@/lib/api-helpers";
import { createSchedulerDomainContext } from "@/lib/domain-context";
import { schedulerErrorResponse } from "@/lib/scheduler-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/schedulers/{connectionId}: disconnects Cal.com or Calendly. Its
 * services book in LobbyStack again; bookings made there stay, and the
 * scheduler keeps them. Works without the scheduler's variables too.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ connectionId: string }> }) {
  try {
    const { connectionId } = await params;
    if (!UUID.test(connectionId)) return jsonError("Scheduler connection not found.", 404, "not_found");
    const { userId, businessId } = await withOperatorTransaction(request, async ({ session, businessId }) => ({ userId: session.user.id, businessId }), { minimumRole: "business_admin" });
    await disconnectScheduler(createSchedulerDomainContext(), { userId, businessId, connectionId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return schedulerErrorResponse(error);
  }
}
