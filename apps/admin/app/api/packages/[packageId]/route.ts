import { NextResponse } from "next/server";

import { deleteInfoPackageInTransaction, getInfoPackageInTransaction, readInfoPackagePatch, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction, type InfoPackageAction } from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// One info package. GET gives it with its files, links and receptionists, and
// what still keeps it from being switched on, to anyone on the team. Owners
// and admins change it: PATCH saves the editor's changes (with revision, the
// one the editor read); POST takes an action, activate, pause, archive or
// restore; DELETE removes a package that was never sent. All answer 404
// while PACKAGES_ENABLED is off.

type Params = { params: Promise<{ packageId: string }> };

const actions = ["activate", "pause", "archive", "restore"] as const;

export async function GET(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const { packageId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const found = await getInfoPackageInTransaction(tx, { businessId, packageId });
      if (!found) throw jsonError("Package not found.", 404, "info_package_not_found");
      return { package: found };
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const patch = readInfoPackagePatch(await readJson(request));
    const { packageId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      package: await updateInfoPackageInTransaction(tx, { businessId, actorUserId: session.user.id, packageId, patch }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const body = await readJson(request);
    const action = typeof body === "object" && body !== null ? (body as { action?: unknown }).action : undefined;
    if (!(actions as readonly unknown[]).includes(action)) throw jsonError("action must be activate, pause, archive or restore.", 400, "invalid_action");
    const { packageId } = await params;
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      package: await setInfoPackageStatusInTransaction(tx, { businessId, actorUserId: session.user.id, packageId, action: action as InfoPackageAction }),
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const { packageId } = await params;
    await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      await deleteInfoPackageInTransaction(tx, { businessId, actorUserId: session.user.id, packageId });
    }, { minimumRole: "business_admin" });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}
