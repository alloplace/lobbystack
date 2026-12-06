import { NextResponse } from "next/server";

import { listInfoPackageDeliveriesInTransaction, loadInfoPackageLimits } from "@lobbystack/domain";
import { isUuid } from "@lobbystack/shared";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// The Sent log of the Info packages page (docs/features/info-packages.md#the-sent-log):
// the business's package emails, newest first, 50 at a time. ?cursor= is the
// page before's nextCursor and ?packageId= keeps one package's. Everyone on
// the team reads it. 404 while PACKAGES_ENABLED is off.

export async function GET(request: Request) {
  try {
    requirePackagesEnabled();
    const query = new URL(request.url).searchParams;
    const packageId = query.get("packageId") ?? undefined;
    if (packageId !== undefined && !isUuid(packageId)) throw jsonError("packageId must be a package's ID.", 400, "invalid_package");
    const cursor = query.get("cursor") ?? undefined;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      ...await listInfoPackageDeliveriesInTransaction(tx, { businessId, cursor, packageId }),
      retentionDays: (await loadInfoPackageLimits(tx, businessId)).retentionDays,
    })));
  } catch (error) { return asApiResponse(error); }
}
