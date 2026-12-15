import { unsubscribeInfoPackageAddress } from "@lobbystack/domain";

import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One-click unsubscribing (RFC 8058) from a package email: its
// List-Unsubscribe header names this address, and a mail app's Unsubscribe
// button posts List-Unsubscribe=One-Click to it, with no cookie and no page.
// It answers in words for the app, never with a redirect. A browser that
// opens the address is sent to the unsubscribe page, which asks first.

type Params = { params: Promise<{ token: string }> };

const HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" };

export async function POST(_request: Request, { params }: Params) {
  const { token } = await params;
  try {
    const done = await unsubscribeInfoPackageAddress(createWorkerDomainContext(), token);
    if (!done) return new Response("This unsubscribe link doesn't open anything.", { status: 404, headers: HEADERS });
    return new Response("Unsubscribed.", { status: 200, headers: HEADERS });
  } catch (error) {
    void reportServerError(error, { operation: "info_package.unsubscribe", route: "/u/[token]/one-click" });
    return new Response("Unsubscribing failed. Try again in a moment.", { status: 503, headers: { ...HEADERS, "retry-after": "5" } });
  }
}

export async function GET(_request: Request, { params }: Params) {
  const { token } = await params;
  return new Response(null, { status: 303, headers: { location: `/u/${encodeURIComponent(token)}`, "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
}
