import { NextResponse } from "next/server";

import { listReceptionistChoicesInTransaction, receptionistStreetsInTransaction } from "@lobbystack/domain";
import { asApiResponse, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/**
 * The business's receptionists that aren't archived, for every dropdown,
 * multiselect and filter: the default first, then the Receptionists page's
 * order, each with the street of its own location, which QR signs name, or
 * null. Anyone on the team reads them.
 */
export async function GET(request: Request) {
  try {
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const choices = await listReceptionistChoicesInTransaction(tx, { businessId });
      const streets = await receptionistStreetsInTransaction(tx, { businessId });
      return { receptionists: choices.map((choice) => ({ ...choice, street: streets.get(choice.id) ?? null })) };
    }));
  } catch (error) { return asApiResponse(error); }
}
