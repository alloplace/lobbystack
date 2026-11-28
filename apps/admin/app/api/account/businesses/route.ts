import { NextResponse } from "next/server";
import { z } from "zod";

import { ACCOUNT_BUSINESS_SEARCH_MAX, accountBusinessFilters, accountBusinessPageSizes, accountBusinessSorts, listAccountBusinesses } from "@lobbystack/domain";
import { asApiResponse, getAppDatabase, requireApiSession } from "@/lib/api-helpers";
import { parseQuery } from "@/lib/request-input";

export const dynamic = "force-dynamic";

// The All businesses page's read (docs/features/all-businesses.md): every
// business the signed-in account belongs to, with its numbers, a page at a
// time. It reads by account, never by business, so it answers the same
// whatever business is open, and for any role. The account comes from the
// session alone; no parameter can name another.
const listQuery = z.object({
  q: z.string().trim().max(ACCOUNT_BUSINESS_SEARCH_MAX, `Search for ${ACCOUNT_BUSINESS_SEARCH_MAX} characters at most.`).optional(),
  filter: z.enum(accountBusinessFilters, `filter is one of ${accountBusinessFilters.join(", ")}.`).optional(),
  sort: z.enum(accountBusinessSorts, `sort is one of ${accountBusinessSorts.join(", ")}.`).optional(),
  limit: z.coerce.number(`limit is ${accountBusinessPageSizes.join(", ")}.`).refine((value) => (accountBusinessPageSizes as readonly number[]).includes(value), { error: `limit is one of ${accountBusinessPageSizes.join(", ")}.` }).optional(),
  // Opaque, from the page before; one the list can't read opens the first page.
  cursor: z.string().max(1_024, "cursor is too long.").optional(),
});

export async function GET(request: Request) {
  try {
    const session = await requireApiSession(request);
    const options = parseQuery(request, listQuery);
    // Every answer is one account's, and changes as calls come in.
    return NextResponse.json(await listAccountBusinesses(getAppDatabase().db, session.user.id, options), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return asApiResponse(error);
  }
}
