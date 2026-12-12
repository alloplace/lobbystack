import { openInfoPackageLink } from "@lobbystack/domain";

import { loadBranding } from "@/lib/branding";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { localeFromRequestHeaders } from "@/lib/locale-request";
import { packageDownloadPage, packageLinkLocale, packageLinkMessagePage, packageLinkResponse } from "@/lib/package-link-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A package email's download page, /d/<token> (docs/features/info-packages.md#links-and-unsubscribing),
// which a website chat's link opens too (docs/features/info-packages.md#share-a-link-in-a-chat):
// the package's files and links while the link works, in the email's or the
// chat's language, else why it opens nothing. The token is checked before
// anything is read, and the page reads only the business it names. It answers
// whatever PACKAGES_ENABLED says, so a link already given keeps working.

type Params = { params: Promise<{ token: string }> };

export async function GET(request: Request, { params }: Params) {
  const { token } = await params;
  const visitor = localeFromRequestHeaders(request.headers).locale;
  const appName = (await loadBranding().catch(() => null))?.appName ?? "";
  let page;
  try {
    page = await openInfoPackageLink(createWorkerDomainContext(), token);
  } catch (error) {
    void reportServerError(error, { operation: "info_package.link_open", route: "/d/[token]" });
    return packageLinkResponse(packageLinkMessagePage({ locale: visitor, appName, message: "unavailable" }), 503);
  }
  if (page.state === "missing") return packageLinkResponse(packageLinkMessagePage({ locale: visitor, appName, message: "missing" }), 404);
  const locale = packageLinkLocale(page.locale, visitor);
  if (page.state !== "open") return packageLinkResponse(packageLinkMessagePage({ locale, appName, message: page.state, via: page.via }), 410);
  return packageLinkResponse(packageDownloadPage({ locale, appName, token, packageName: page.packageName, senderName: page.senderName, expiresAt: page.expiresAt, timeZone: page.timeZone, items: page.items, via: page.via }));
}
