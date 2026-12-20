import type { DatabaseTransaction } from "@lobbystack/db";
import { logEvent } from "@lobbystack/telemetry/node";

import { queueOperatorAlertInTransaction } from "../notifications";
import { handToTeamInTransaction } from "./handOff";

// A reply of the receptionist's that a carrier filtered (Twilio's 30007 in the
// status callback, docs/features/sms.md): the customer never got it, and the
// next reply would likely be filtered too. Filtering that goes on can get the
// business's number blocked by the carriers, so a person takes the
// conversation, and the operator sees how often it happens.

/**
 * After a carrier filtered one of the receptionist's replies: hands the
 * conversation to the team, unless a team member already has it, alerts the
 * team as aiReplyFailed once for the reply, and logs text_reply.filtered for
 * the deployment's operator. Twilio's own failed-text alert goes out beside it.
 */
export async function textReplyFilteredInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; replyMessageId: string; now?: Date }): Promise<void> {
  await handToTeamInTransaction(tx, { businessId: input.businessId, conversationId: input.conversationId, now: input.now ?? new Date(), requested: false, whileReceptionistHasIt: true });
  await queueOperatorAlertInTransaction(tx, {
    businessId: input.businessId,
    eventKind: "aiReplyFailed",
    eventKey: `aiReplyFailed:filtered:${input.replyMessageId}`,
    subject: "A carrier blocked a reply",
    body: "A mobile carrier filtered one of the receptionist's replies, so the customer didn't get it, and the team now has the conversation. Open the inbox to reply in your own words. If it happens again, look over the SMS instructions on AI settings for links or words that read like advertising.",
  });
  logEvent("warn", "text_reply.filtered", { businessId: input.businessId, conversationId: input.conversationId, replyMessageId: input.replyMessageId });
}
