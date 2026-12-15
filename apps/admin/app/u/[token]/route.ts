import { loadInfoPackageUnsubscribe, unsubscribeInfoPackageAddress } from "@lobbystack/domain";

import { loadBranding } from "@/lib/branding";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { localeFromRequestHeaders } from "@/lib/locale-request";
import { packageLinkMessagePage, packageLinkResponse, packageUnsubscribePage } from "@/lib/package-link-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A package email's unsubscribe page, /u/<token> (docs/features/info-packages.md#links-and-unsubscribing).
// Opening it changes nothing, since mail scanners open links: its button
// posts back here, which stops the business's package emails to the address
// for good and shows the page again, now saying so. The one-click
// unsubscribing that mail apps offer posts to /u/<token>/one-click.

type Params = { params: Promise<{ token: string }> };

async function context(request: Request) {
  return { locale: localeFromRequestHeaders(request.headers).locale, appName: (await loadBranding().catch(() => null))?.appName ?? "" };
}

export async function GET(request: Request, { params }: Params) {
  const { token } = await params;
  const { locale, appName } = await context(request);
  let state;
  try {
    state = await loadInfoPackageUnsubscribe(createWorkerDomainContext(), token);
  } catch (error) {
    void reportServerError(error, { operation: "info_package.unsubscribe_open", route: "/u/[token]" });
    return packageLinkResponse(packageLinkMessagePage({ locale, appName, message: "unavailable" }), 503);
  }
  if (!state) return packageLinkResponse(packageLinkMessagePage({ locale, appName, message: "missing" }), 404);
  return packageLinkResponse(packageUnsubscribePage({ locale, appName, token, senderName: state.senderName, unsubscribed: state.unsubscribed }));
}

export async function POST(request: Request, { params }: Params) {
  const { token } = await params;
  let done;
  try {
    done = await unsubscribeInfoPackageAddress(createWorkerDomainContext(), token);
  } catch (error) {
    void reportServerError(error, { operation: "info_package.unsubscribe", route: "/u/[token]" });
    const { locale, appName } = await context(request);
    return packageLinkResponse(packageLinkMessagePage({ locale, appName, message: "unavailable" }), 503);
  }
  if (!done) {
    const { locale, appName } = await context(request);
    return packageLinkResponse(packageLinkMessagePage({ locale, appName, message: "missing" }), 404);
  }
  // Back to the page, which now says the address is unsubscribed; reloading it posts nothing again.
  return new Response(null, { status: 303, headers: { location: `/u/${encodeURIComponent(token)}`, "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
}
