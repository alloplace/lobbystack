import { NextResponse } from "next/server";

import { listReceptionistChoicesInTransaction, receptionistPlacesInTransaction } from "@lobbystack/domain";
import { asApiResponse, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

/**
 * The business's receptionists that aren't archived, for every dropdown,
 * multiselect and filter: the default first, then the Receptionists page's
 * order, each with the street of its own location, which QR signs name, and
 * its address key, which the receptionist dialog compares to warn about two
 * at the same address; both null without a street. Anyone on the team reads
 * them.
 */
export async function GET(request: Request) {
  try {
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const choices = await listReceptionistChoicesInTransaction(tx, { businessId });
      const places = await receptionistPlacesInTransaction(tx, { businessId });
      return { receptionists: choices.map((choice) => ({ ...choice, street: places.get(choice.id)?.street ?? null, addressKey: places.get(choice.id)?.addressKey ?? null })) };
    }));
  } catch (error) { return asApiResponse(error); }
}
