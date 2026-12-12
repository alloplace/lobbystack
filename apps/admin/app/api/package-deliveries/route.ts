import { NextResponse } from "next/server";

import { countInfoPackageRequestsInTransaction, infoPackageRefusalError, listInfoPackageDeliveriesInTransaction, loadInfoPackageLimits, readInfoPackageHandSendInput, sendInfoPackageByHandInTransaction } from "@lobbystack/domain";
import { INFO_PACKAGE_DELIVERY_STATUSES, isUuid, type InfoPackageDeliveryStatus } from "@lobbystack/shared";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// The Sent log of the Autoresponders page (docs/features/info-packages.md#the-sent-log):
// the business's package emails, the download links website chats showed
// (docs/features/info-packages.md#share-a-link-in-a-chat), and the requests
// that wait for the team, newest first, 50 at a time. ?cursor= is the page
// before's nextCursor, ?packageId= keeps one package's, ?callId= one call's,
// which the call's page lists, ?contactId= one contact's, ?status= one status
// (requested: the requests; shared: the chats' links), and ?limit= takes 1 to
// 100 rows. `waiting` counts the requests.
// Everyone on the team reads it. POST is the team's Send a package
// (docs/features/info-packages.md#sending-by-hand), for everyone but viewers.
// Both answer 404 while PACKAGES_ENABLED is off.

function readId(query: URLSearchParams, name: "packageId" | "callId" | "contactId", words: string): string | undefined {
  const value = query.get(name) ?? undefined;
  if (value !== undefined && !isUuid(value)) throw jsonError(`${name} must be ${words} ID.`, 400, `invalid_${name.replace(/Id$/, "")}`);
  return value;
}

export async function GET(request: Request) {
  try {
    requirePackagesEnabled();
    const query = new URL(request.url).searchParams;
    const packageId = readId(query, "packageId", "a package's");
    const callId = readId(query, "callId", "a call's");
    const contactId = readId(query, "contactId", "a contact's");
    const status = query.get("status") ?? undefined;
    if (status !== undefined && !(INFO_PACKAGE_DELIVERY_STATUSES as readonly string[]).includes(status)) throw jsonError("status must be one of the Sent log's statuses.", 400, "invalid_status");
    const limit = query.get("limit") === null ? undefined : Number(query.get("limit"));
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) throw jsonError("limit must be 1 to 100.", 400, "invalid_limit");
    const cursor = query.get("cursor") ?? undefined;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      ...await listInfoPackageDeliveriesInTransaction(tx, { businessId, cursor, limit, packageId, callId, contactId, status: status as InfoPackageDeliveryStatus | undefined }),
      retentionDays: (await loadInfoPackageLimits(tx, businessId)).retentionDays,
      waiting: await countInfoPackageRequestsInTransaction(tx, businessId),
    })));
  } catch (error) { return asApiResponse(error); }
}

/** Sends `packageId`, or the request `requestId`, to `email`, greeting `firstName`, for `contactId` or `callId` when given. */
export async function POST(request: Request) {
  try {
    requirePackagesEnabled();
    const input = readInfoPackageHandSendInput(await readJson(request));
    const outcome = await withOperatorTransaction(request, async ({ session, businessId, tx }) => (
      await sendInfoPackageByHandInTransaction(tx, { businessId, actorUserId: session.user.id, ...input })
    ), { minimumRole: "scheduler" });
    if (outcome.status === "refused") throw infoPackageRefusalError(outcome.reason);
    return NextResponse.json({ sentTo: outcome.to, deliveryId: outcome.deliveryId });
  } catch (error) { return asApiResponse(error); }
}
