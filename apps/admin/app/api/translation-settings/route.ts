import { NextResponse } from "next/server";

import { hasMinimumRole, loadTranslationLocaleInTransaction, requireBusinessMembership, saveTranslationLocaleInTransaction } from "@lobbystack/domain";
import { isTranslationLocale } from "@lobbystack/shared";

import { asApiResponse, jsonError, readJson, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// The language the team reads conversations in (docs/features/translations.md):
// every member can read it, and owners and admins change it or turn
// translation off with null.

export async function GET(request: Request) {
  try {
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      const membership = await requireBusinessMembership(tx, { userId: session.user.id, businessId });
      return { locale: await loadTranslationLocaleInTransaction(tx, { businessId }), canEdit: hasMinimumRole(membership.role, "business_admin") };
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function PUT(request: Request) {
  try {
    const body = await readJson(request);
    const { locale, ...rest } = typeof body === "object" && body !== null ? body as Record<string, unknown> : {};
    if (Object.keys(rest).length || !isTranslationLocale(locale)) {
      return jsonError("Send locale: one of the languages calls open in, or null to turn translation off.", 400, "translation_settings_invalid");
    }
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      locale: await saveTranslationLocaleInTransaction(tx, { businessId, locale, audit: { actorUserId: session.user.id } }),
      canEdit: true,
    }), { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}
