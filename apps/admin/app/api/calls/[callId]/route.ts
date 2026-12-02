import { NextResponse } from "next/server";

import { completeVoiceFollowUpTasks, deleteCall, getCallDetail, requestCallTranslation, setCallArchived, setCallCallerBlocked } from "@lobbystack/domain";
import { isUuid } from "@lobbystack/shared";
import { asApiResponse, jsonError, readJson, requireOperatorBusiness } from "@/lib/api-helpers";
import { createDomainContext } from "@/lib/domain-context";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ callId: string }> }) {
  try {
    const { callId } = await params;
    const { session, businessId } = await requireOperatorBusiness(request);
    // A malformed id would make Postgres throw on the uuid comparison.
    const detail = isUuid(callId) ? await getCallDetail(createDomainContext(), { userId: session.user.id, businessId, callId }) : null;
    if (!detail) return NextResponse.json({ error: "Call not found.", code: "not_found" }, { status: 404 });
    return NextResponse.json(detail);
  } catch (error) {
    return asApiResponse(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ callId: string }> }) {
  try {
    const { session, businessId } = await requireOperatorBusiness(request);
    const body = await readJson(request) as { action?: string; inboxItemId?: unknown };
    if (!body || !["complete_follow_up", "archive", "restore", "translate", "block_caller", "unblock_caller"].includes(body.action ?? "")) return jsonError("action must be complete_follow_up, archive, restore, translate, block_caller or unblock_caller.", 400);
    // With inboxItemId, only that follow-up; without, every one on the call.
    const { inboxItemId } = body;
    if (inboxItemId !== undefined && !isUuid(inboxItemId)) return jsonError("inboxItemId must be a UUID.", 400, "invalid_request");
    const { callId } = await params;
    if (!isUuid(callId)) return jsonError("Call not found.", 404, "not_found");
    if (body.action === "block_caller" || body.action === "unblock_caller") {
      // Blocks the number the call came from, so its next calls are declined and its texts get no replies; 409 when there's no number to block.
      const blocked = await setCallCallerBlocked(createDomainContext(), { userId: session.user.id, businessId, callId, blocked: body.action === "block_caller" });
      return blocked ? NextResponse.json(blocked) : jsonError("Call not found.", 404, "not_found");
    }
    if (body.action === "translate") {
      // Translates the turns still waiting into the business's language, in a job; queued is false when none wait.
      const requested = await requestCallTranslation(createDomainContext(), { userId: session.user.id, businessId, callId });
      return requested ? NextResponse.json(requested) : jsonError("Call not found.", 404, "not_found");
    }
    if (body.action !== "complete_follow_up") {
      // Archiving hides the call from the Calls list and Home; nothing is deleted.
      const archived = await setCallArchived(createDomainContext(), { userId: session.user.id, businessId, callId, archived: body.action === "archive" });
      return archived ? NextResponse.json(archived) : jsonError("Call not found.", 404, "not_found");
    }
    return NextResponse.json(await completeVoiceFollowUpTasks(createDomainContext(), { userId: session.user.id, businessId, callId, ...(inboxItemId ? { inboxItemId } : {}) }));
  } catch (error) {
    return asApiResponse(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ callId: string }> }) {
  try {
    const { session, businessId } = await requireOperatorBusiness(request);
    const { callId } = await params;
    if (!isUuid(callId)) return jsonError("Call not found.", 404, "not_found");
    // Deletes an ended call for good, with what is only about it; 409 call_in_progress while it runs.
    const deleted = await deleteCall(createDomainContext(), { userId: session.user.id, businessId, callId });
    return deleted ? NextResponse.json(deleted) : jsonError("Call not found.", 404, "not_found");
  } catch (error) {
    return asApiResponse(error);
  }
}
