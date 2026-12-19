import { NextResponse } from "next/server";

import { hasMinimumRole, loadTextReplyModeInTransaction, requireBusinessMembership, saveTextReplyModeInTransaction, textsFromCanadianNumberInTransaction } from "@lobbystack/domain";
import { isTextReplyMode } from "@lobbystack/shared";

import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requireTextRepliesEnabled } from "@/lib/text-replies-setting";

export const dynamic = "force-dynamic";

// The business's Answer texts setting (docs/roadmap/sms-ai-replies.md): off,
// or always, when the receptionist answers the texts people send the
// business's number. Every member can read it; owners and admins change it.
// Both answer 404 while AI_TEXT_REPLIES_ENABLED is off. GET also says whether
// the business texts from a Canadian local number of its own, the only kind
// replies go out from in phase 1: AI settings explains, and keeps the setting
// from going on, without one. PUT saves either way, and the reply job stays
// quiet (business_number) until the business has one.

export async function GET(request: Request) {
  try {
    requireTextRepliesEnabled();
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      const membership = await requireBusinessMembership(tx, { userId: session.user.id, businessId });
      return {
        mode: await loadTextReplyModeInTransaction(tx, { businessId }),
        canEdit: hasMinimumRole(membership.role, "business_admin"),
        canadianNumber: await textsFromCanadianNumberInTransaction(tx, { businessId }),
      };
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function PUT(request: Request) {
  try {
    requireTextRepliesEnabled();
    const body = await readJson(request);
    const { mode, ...rest } = typeof body === "object" && body !== null ? body as Record<string, unknown> : {};
    if (Object.keys(rest).length || !isTextReplyMode(mode)) return jsonError("Send mode: off or always.", 400, "text_reply_settings_invalid");
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      // keptWithTeam: the text conversations the team was answering, which stay with it.
      ...await saveTextReplyModeInTransaction(tx, { businessId, mode, audit: { actorUserId: session.user.id } }),
      canEdit: true,
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}
