import { NextResponse } from "next/server";

import { receiveSchedulerWebhook } from "@lobbystack/domain";
import { runAfterResponse } from "@/lib/after-response";
import { createDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A delivery names a booking or two; anything this large isn't one.
const MAX_BODY_BYTES = 256 * 1024;

type Params = { params: Promise<{ businessId: string; connectionId: string }> };

/**
 * POST /api/webhooks/{calcom,calendly}/{businessId}/{connectionId}: a
 * scheduler reports a booking cancelled or moved there. Each connection has
 * its own address and signing key, so the delivery is checked with that
 * connection's key, then each booking it names that LobbyStack made is read
 * again from the scheduler by the worker: a delivery can only ask for a
 * re-read, never say what changed. 401 for a signature or address that
 * doesn't match; 200 otherwise, whether or not the bookings were LobbyStack's.
 */
export function schedulerWebhookRoute(provider: "calcom" | "calendly") {
  const route = `/api/webhooks/${provider}/[businessId]/[connectionId]`;
  return async function POST(request: Request, { params }: Params): Promise<Response> {
    const { businessId, connectionId } = await params;
    if (!UUID.test(businessId) || !UUID.test(connectionId)) return new NextResponse("Not found", { status: 404 });
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return new NextResponse("Payload too large", { status: 413 });
    try {
      const rawBody = await request.text();
      if (Buffer.byteLength(rawBody) > MAX_BODY_BYTES) return new NextResponse("Payload too large", { status: 413 });
      const result = await receiveSchedulerWebhook(createDomainContext(), { provider, businessId, connectionId, rawBody, headers: request.headers });
      if (result === "invalid") return new NextResponse("Unauthorized", { status: 401 });
      return NextResponse.json({ accepted: true, queued: result === "queued" });
    } catch (error) {
      // The scheduler tries the delivery again, and this errorId is in PostHog beside it.
      const errorId = crypto.randomUUID();
      runAfterResponse(async () => await reportServerError(error, { operation: `${provider}.webhook`, errorId, route }));
      return NextResponse.json({ error: "Webhook processing failed.", errorId }, { status: 500, headers: { "x-error-id": errorId } });
    }
  };
}
