import { NextResponse } from "next/server";

import type { DatabaseTransaction } from "@lobbystack/db";
import { getBusinessPublicProfileSettings, hasMinimumRole, requireBusinessMembership, textReplyNumberInTransaction, updateBusinessPublicProfile, type PublicProfileSettingsView } from "@lobbystack/domain";
import { publicProfileSettingsSchema } from "@lobbystack/shared";

import { asApiResponse, readJson, withOperatorTransaction } from "@/lib/api-helpers";
import { publicProfileUrl } from "@/lib/public-profile-page";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

export const dynamic = "force-dynamic";

// The business's public page at /profile/<slug>: every member can read its
// settings, and owners and admins change and publish it. Both answers carry
// textNumber, the number the receptionist answers texts at while the
// deployment answers texts (AI_TEXT_REPLIES_ENABLED), else null: Settings →
// QR code can print it on a sign (docs/features/public-profile-and-qr.md).

async function withUrl(tx: DatabaseTransaction, businessId: string, view: PublicProfileSettingsView, canEdit: boolean) {
  const textNumber = textRepliesEnabled() ? await textReplyNumberInTransaction(tx, { businessId }) : null;
  return { ...view, url: publicProfileUrl(view.slug), canEdit, textNumber };
}

export async function GET(request: Request) {
  try {
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      const membership = await requireBusinessMembership(tx, { userId: session.user.id, businessId });
      return await withUrl(tx, businessId, await getBusinessPublicProfileSettings(tx, { businessId }), hasMinimumRole(membership.role, "business_admin"));
    }));
  } catch (error) { return asApiResponse(error); }
}

export async function PUT(request: Request) {
  try {
    return NextResponse.json(await withOperatorTransaction(request, async ({ session, businessId, tx }) => {
      const parsed = publicProfileSettingsSchema.safeParse(await readJson(request));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw NextResponse.json({ error: issue?.message ?? "The page settings are invalid.", code: "public_profile_invalid", field: issue?.path.join(".") ?? null }, { status: 400 });
      }
      return await withUrl(tx, businessId, await updateBusinessPublicProfile(tx, { businessId, userId: session.user.id, settings: parsed.data }), true);
    }, { minimumRole: "business_admin" }));
  } catch (error) { return asApiResponse(error); }
}
