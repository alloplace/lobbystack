import { NextResponse } from "next/server";

import { createInfoPackageInTransaction, listInfoPackagesInTransaction, loadInfoPackageUsageInTransaction, readInfoPackageCreateInput } from "@lobbystack/domain";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// The business's info packages, for the Autoresponders page
// (docs/features/info-packages.md). GET lists the ones in use, newest first,
// or the archived ones with ?view=archived, with what the plan allows and what
// the business uses of it. Anyone on the team reads them; owners and admins
// add one with POST, as a draft no receptionist offers. Both answer 404 while
// PACKAGES_ENABLED is off.

export async function GET(request: Request) {
  try {
    requirePackagesEnabled();
    const view = new URL(request.url).searchParams.get("view");
    if (view !== null && view !== "current" && view !== "archived") throw jsonError("view must be current or archived.", 400, "invalid_view");
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      packages: await listInfoPackagesInTransaction(tx, { businessId, view: view ?? "current" }),
      usage: await loadInfoPackageUsageInTransaction(tx, { businessId }),
    })));
  } catch (error) { return asApiResponse(error); }
}

/** Adds a package named `name`, with `offerWhen` when given. */
export async function POST(request: Request) {
  try {
    requirePackagesEnabled();
    const input = readInfoPackageCreateInput(await readJson(request));
    const created = await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
      await createInfoPackageInTransaction(tx, { businessId, actorUserId: session.user.id, package: input })
    ), { minimumRole: "business_admin" });
    return NextResponse.json({ package: created }, { status: 201 });
  } catch (error) { return asApiResponse(error); }
}
