import { NextResponse } from "next/server";

import { infoPackageRefusalError, requestInfoPackageSendInTransaction } from "@lobbystack/domain";
import { isUuid, normalizeInterfaceLocale } from "@lobbystack/shared";
import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { localeFromRequestHeaders } from "@/lib/locale-request";
import { requirePackagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

// A test of a package, from its editor (docs/features/info-packages.md#sending):
// the email a person who asks for it gets, marked as a test, to the signed-in
// owner or admin's own address, in the language their dashboard shows, or in
// the body's `locale` (en, fr, es or sr), which the editor sends to test the
// text in another language. A draft can be tested once it has a subject and
// something to send. Ten tests a day at most; they count for no plan
// allowance. 404 while PACKAGES_ENABLED is off.

type Params = { params: Promise<{ packageId: string }> };

export async function POST(request: Request, { params }: Params) {
  try {
    requirePackagesEnabled();
    const { packageId } = await params;
    // A malformed id would make PostgreSQL throw on the uuid comparison.
    if (!isUuid(packageId)) throw jsonError("Package not found.", 404, "info_package_not_found");
    const body = await readJson(request);
    const chosen = typeof body === "object" && body !== null ? (body as { locale?: unknown }).locale : undefined;
    const locale = chosen === undefined || chosen === null ? localeFromRequestHeaders(request.headers).locale : normalizeInterfaceLocale(typeof chosen === "string" ? chosen : null);
    if (!locale) throw jsonError("locale must be en, fr, es or sr.", 400, "invalid_locale");
    const outcome = await withOperatorTransaction(request, async ({ session, businessId, tx }) => await requestInfoPackageSendInTransaction(tx, {
      businessId,
      packageId,
      // An account without an email can't get a test, and is refused as an address that isn't one.
      email: session.user.email ?? "",
      firstName: session.user.name?.trim().split(/\s+/)[0],
      channel: "dashboard",
      request: "test",
      requestedByUserId: session.user.id,
      locale,
    }), { minimumRole: "business_admin" });
    if (outcome.status === "refused") throw infoPackageRefusalError(outcome.reason);
    return NextResponse.json({ sentTo: outcome.to, deliveryId: outcome.deliveryId });
  } catch (error) { return asApiResponse(error); }
}
