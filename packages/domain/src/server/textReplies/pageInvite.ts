import { and, asc, desc, eq, sql } from "drizzle-orm";

import { entryLinks, receptionistLocations, type DatabaseTransaction } from "@lobbystack/db";
import { isTextRepliesEnabled } from "@lobbystack/shared";

import { textCodeInTransaction } from "../textCodes";
import { loadTextReplyModeInTransaction, textReplyNumberInTransaction } from "./settings";

// The Text link on a public page (docs/features/public-profile-and-qr.md#text-from-the-page):
// while the page's receptionist answers texts, the page offers the number
// replies go out from, with the code that brings a text to that receptionist
// (textCodes.ts). A receptionist's own page carries its listing's MLS® number,
// else its newest active sign's code, so the text reaches it even when the
// texter's conversation was about another listing. The business page, and a
// page without a code, carry none, so the number itself must reach the page's
// receptionist, as a new text to it would: otherwise the page offers no link.

/** What a page invites texts with: the number to text and the code the text starts with, null when the number alone reaches the receptionist. */
export type PageTextInvite = { number: string; code: string | null };

/**
 * The code a text can carry to reach a receptionist, as a sign prints it: its
 * listing's MLS® number, else its newest active sign's code, each only when a
 * text holding it would name this receptionist; null when neither would.
 */
async function receptionistTextCodeInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<string | null> {
  const [location] = await tx.select({ listingId: receptionistLocations.listingId }).from(receptionistLocations)
    .where(and(eq(receptionistLocations.businessId, input.businessId), eq(receptionistLocations.receptionistId, input.receptionistId)))
    .limit(1);
  const [sign] = await tx.select({ code: entryLinks.code }).from(entryLinks)
    .where(and(eq(entryLinks.businessId, input.businessId), eq(entryLinks.receptionistId, input.receptionistId), eq(entryLinks.status, "active")))
    .orderBy(desc(entryLinks.createdAt), asc(entryLinks.id))
    .limit(1);
  for (const candidate of [location?.listingId, sign?.code]) {
    if (!candidate) continue;
    const named = await textCodeInTransaction(tx, { businessId: input.businessId, bodies: [candidate] });
    if (named?.receptionistId === input.receptionistId) return named.code;
  }
  return null;
}

/**
 * What the page a receptionist answers invites texts with, or null when it
 * shouldn't: the deployment's AI_TEXT_REPLIES_ENABLED, the business's Answer
 * texts and the receptionist's own switch must be on, the business must text
 * from a Canadian local number, and the text must reach the receptionist, by
 * its code or by the number. `businessPage` is the business page, which the
 * default receptionist answers and which carries no code, as its sign doesn't.
 */
export async function pageTextInviteInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string; businessPage: boolean }): Promise<PageTextInvite | null> {
  if (!isTextRepliesEnabled(process.env)) return null;
  const number = await textReplyNumberInTransaction(tx, input);
  if (!number || await loadTextReplyModeInTransaction(tx, input) === "off") return null;
  // The receptionist's own switch, and whom a new text to the number reaches, as receiveInboundSms picks it.
  const result = await tx.execute<{ answers: boolean; reaches: string | null }>(sql`
    select
      coalesce((
        select switch.answers from public.text_reply_receptionists switch
        where switch.business_id = ${input.businessId}::uuid and switch.receptionist_id = ${input.receptionistId}::uuid
      ), true) as answers,
      (
        select app.effective_receptionist(number.business_id, number.receptionist_id) from public.phone_numbers number
        where number.business_id = ${input.businessId}::uuid and number.e164 = ${number} and number.status <> 'reclaimed'
        order by number.created_at desc, number.id limit 1
      ) as reaches`);
  const row = result.rows[0];
  if (!row?.answers) return null;
  const code = input.businessPage ? null : await receptionistTextCodeInTransaction(tx, input);
  if (code) return { number, code };
  return row.reaches === input.receptionistId ? { number, code: null } : null;
}
