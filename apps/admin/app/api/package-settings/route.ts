import { NextResponse } from "next/server";

import { loadInfoPackageSettingsInTransaction, readInfoPackageSettingsInput, resumeInfoPackageSendingInTransaction, saveInfoPackageSettingsInTransaction } from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// The business's sending settings for info packages
// (docs/features/info-packages.md#fill-in-the-sending-settings): the sender name, the
// reply-to inbox, the mailing address and contact line every package email
// carries, and the privacy policy link. GET is for anyone on the team; PUT
// saves them and POST {"action":"resume"} lets a paused business send again,
// for owners and admins. All answer 404 while PACKAGES_ENABLED is off.

export async function GET(request: Request) {
  try {
    requirePackagesEnabled();
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      settings: await loadInfoPackageSettingsInTransaction(tx, { businessId }),
    })));
  } catch (error) { return asApiResponse(error); }
}

export async function PUT(request: Request) {
  try {
    requirePackagesEnabled();
    const settings = readInfoPackageSettingsInput(await readJson(request));
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      settings: await saveInfoPackageSettingsInTransaction(tx, { businessId, actorUserId: session.user.id, settings }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request) {
  try {
    requirePackagesEnabled();
    const body = await readJson(request);
    if (typeof body !== "object" || body === null || (body as { action?: unknown }).action !== "resume") throw jsonError("action must be resume.", 400, "invalid_action");
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      settings: await resumeInfoPackageSendingInTransaction(tx, { businessId, actorUserId: session.user.id }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}
