import { NextResponse } from "next/server";

import { dismissInfoPackageRequestInTransaction, infoPackageRefusalError, resendInfoPackageDeliveryInTransaction, turnOffInfoPackageLinkInTransaction } from "@lobbystack/domain";
import { isUuid } from "@lobbystack/shared";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// The team's actions on one package email of the Sent log
// (docs/features/info-packages.md#the-sent-log). POST with action "resend"
// sends the package to the same person again, under every limit but the one
// that stops a second send the same day, and never for a link a website chat
// showed, which went to no address (409 info_package_chat_link);
// "turnLinkOff" stops an email's or a chat's link from opening the
// documents, for good; "dismiss" removes a request that wasn't
// sent (docs/features/info-packages.md#requests-that-werent-sent). Everyone
// on the team but viewers. 404 while PACKAGES_ENABLED is off.

type Params = { params: Promise<{ deliveryId: string }> };

const actions = ["resend", "turnLinkOff", "dismiss"] as const;

export async function POST(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const body = await readJson(request);
    const action = typeof body === "object" && body !== null ? (body as { action?: unknown }).action : undefined;
    if (!(actions as readonly unknown[]).includes(action)) throw jsonError("action must be resend, turnLinkOff or dismiss.", 400, "invalid_action");
    const { deliveryId } = await params;
    if (!isUuid(deliveryId)) throw jsonError("That package email was not found.", 404, "info_package_delivery_not_found");
    if (action === "turnLinkOff") {
      return NextResponse.json({ delivery: await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
        await turnOffInfoPackageLinkInTransaction(tx, { businessId, actorUserId: session.user.id, deliveryId })
      ), { minimumRole: "scheduler" }) });
    }
    if (action === "dismiss") {
      await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
        await dismissInfoPackageRequestInTransaction(tx, { businessId, actorUserId: session.user.id, deliveryId });
      }, { minimumRole: "scheduler" });
      return NextResponse.json({ dismissed: true });
    }
    const outcome = await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
      await resendInfoPackageDeliveryInTransaction(tx, { businessId, actorUserId: session.user.id, deliveryId })
    ), { minimumRole: "scheduler" });
    if (outcome.status === "refused") throw infoPackageRefusalError(outcome.reason);
    return NextResponse.json({ sentTo: outcome.to, deliveryId: outcome.deliveryId });
  } catch (error) { return asApiResponse(error); }
}
