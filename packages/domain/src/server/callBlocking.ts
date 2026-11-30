import { and, eq, ne, sql } from "drizzle-orm";

import { calls, contacts, phoneNumbers, receptionistProfiles, staff, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";

import { requireBusinessAdmin } from "../authz";
import { setContactBlockInTransaction } from "./contacts";
import type { DomainContext } from "./context";

function callerBlockRefusal(message: string, code: "caller_has_no_number" | "own_number"): Error & { status: number; code: string } {
  return Object.assign(new Error(message), { status: 409, code });
}

/**
 * Whether a number is the business's own: one of its phone numbers, or a
 * staff member's or receptionist's transfer number. Transfer numbers are
 * typed by people, so only their digits are compared.
 */
async function isBusinessOwnNumber(tx: DatabaseTransaction, input: { businessId: string; phone: string }): Promise<boolean> {
  const digits = input.phone.replace(/\D/g, "");
  if (!digits) return false;
  const transferDigits = (column: typeof staff.transferNumber | typeof receptionistProfiles.transferNumber) => sql`regexp_replace(coalesce(${column}, ''), '[^0-9]', '', 'g')`;
  const owned = await tx.select({ id: phoneNumbers.id }).from(phoneNumbers).where(and(eq(phoneNumbers.businessId, input.businessId), eq(phoneNumbers.e164, input.phone), ne(phoneNumbers.status, "reclaimed"))).limit(1);
  if (owned.length) return true;
  const staffMember = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.businessId, input.businessId), eq(transferDigits(staff.transferNumber), digits))).limit(1);
  if (staffMember.length) return true;
  const receptionist = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, input.businessId), eq(transferDigits(receptionistProfiles.transferNumber), digits))).limit(1);
  return receptionist.length > 0;
}

/**
 * Blocks or unblocks the number a call came from, from the call's page.
 * Owners and admins only, as on Contacts. The block is the caller's
 * contact's (setContactBlockInTransaction), which is one number per
 * business, so it holds from that number's next call. Refuses with 409 a
 * call with no number to block (a website call, a hidden number) and, when
 * blocking, one of the business's own numbers. Null when the business has no
 * such call.
 */
export async function setCallCallerBlocked(
  context: DomainContext,
  input: { userId: string; businessId: string; callId: string; blocked: boolean },
): Promise<{ contactId: string; blockedAt: Date | null } | null> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    const call = (await tx.select({ id: calls.id, transport: calls.transport, contactId: calls.contactId, phone: contacts.phone }).from(calls).leftJoin(contacts, and(eq(contacts.id, calls.contactId), eq(contacts.businessId, calls.businessId))).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1))[0];
    if (!call) return null;
    // Anything over the browser is a website call, as voice.ts splits them.
    if (!call.contactId || !call.phone || call.transport.includes("web")) throw callerBlockRefusal("This call has no phone number to block.", "caller_has_no_number");
    if (input.blocked && await isBusinessOwnNumber(tx, { businessId: input.businessId, phone: call.phone })) throw callerBlockRefusal("This is one of the business's own numbers, so it can't be blocked.", "own_number");
    const result = await setContactBlockInTransaction(tx, { businessId: input.businessId, contactId: call.contactId, blocked: input.blocked, userId: input.userId, source: "call_page", callId: call.id });
    return result ? { contactId: result.contactId, blockedAt: result.blockedAt } : null;
  });
}
