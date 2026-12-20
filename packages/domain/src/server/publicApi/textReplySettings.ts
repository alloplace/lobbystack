import type { DatabaseTransaction } from "@lobbystack/db";
import type { ApiTextReplyReceptionist, ApiTextReplySettings, ApiTextReplySettingsUpdate, ApiTextReplySettingsUpdated } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { listTextReplyReceptionistsInTransaction, saveTextReplyReceptionistInTransaction } from "../textReplies/receptionists";
import { loadTextReplyModeInTransaction, saveTextReplyModeInTransaction, textsFromCanadianNumberInTransaction } from "../textReplies/settings";
import { conflict, notFound } from "./errors";
import { callerAudit, inBusiness, type ApiCaller } from "./operations";

// Answer texts in the v1 API (docs/roadmap/sms-ai-replies.md): GET and PATCH
// /text-reply-settings, and MCP's get_ and update_text_reply_settings. The
// admin answers 404 before these run while AI_TEXT_REPLIES_ENABLED is off.
// A change goes through the dashboard's own functions, which record who made
// it and leave with the team the conversations it was answering; and, as AI
// settings won't, turning the business's on is refused until the business
// texts from a Canadian local number, the only kind replies go out from.
// One PATCH changes the mode, then each receptionist named, all or nothing.

async function receptionistsForApi(tx: DatabaseTransaction, businessId: string): Promise<ApiTextReplyReceptionist[]> {
  return (await listTextReplyReceptionistsInTransaction(tx, { businessId })).map((receptionist) => ({
    receptionist_id: receptionist.receptionistId,
    name: receptionist.name,
    is_default: receptionist.isDefault,
    answers: receptionist.answers,
  }));
}

/** The business's Answer texts setting, whether it texts from a Canadian local number of its own, and each receptionist's own switch. */
export async function getTextReplySettingsForApi(context: DomainContext, caller: ApiCaller): Promise<ApiTextReplySettings> {
  return await inBusiness(context, caller, async (tx) => ({
    mode: await loadTextReplyModeInTransaction(tx, { businessId: caller.businessId }),
    canadian_number: await textsFromCanadianNumberInTransaction(tx, { businessId: caller.businessId }),
    receptionists: await receptionistsForApi(tx, caller.businessId),
  }));
}

/**
 * Turns Answer texts on or off, and switches receptionists' own texts. What
 * already is changes nothing. Turning the business's on without a Canadian
 * local number is a 409, as is an archived receptionist; one the business
 * doesn't have is a 404.
 */
export async function updateTextReplySettingsForApi(context: DomainContext, caller: ApiCaller, input: ApiTextReplySettingsUpdate): Promise<ApiTextReplySettingsUpdated> {
  return await inBusiness(context, caller, async (tx) => {
    const businessId = caller.businessId;
    const audit = callerAudit(caller);
    const canadianNumber = await textsFromCanadianNumberInTransaction(tx, { businessId });
    let keptWithTeam = 0;
    if (input.mode !== undefined) {
      const before = await loadTextReplyModeInTransaction(tx, { businessId });
      if (before === "off" && input.mode !== "off" && !canadianNumber) {
        throw conflict("Answer texts needs a Canadian local number of the business's own, since replies go out only from one. Find one with POST /phone-numbers/search.");
      }
      keptWithTeam += (await saveTextReplyModeInTransaction(tx, { businessId, mode: input.mode, audit })).keptWithTeam;
    }
    for (const change of input.receptionists ?? []) {
      const saved = await saveTextReplyReceptionistInTransaction(tx, { businessId, receptionistId: change.receptionist_id, answers: change.answers, audit });
      if (!saved.ok) throw saved.reason === "archived" ? conflict(`Restore receptionist ${change.receptionist_id} first.`) : notFound(`Receptionist ${change.receptionist_id}`);
      keptWithTeam += saved.keptWithTeam;
    }
    return {
      mode: await loadTextReplyModeInTransaction(tx, { businessId }),
      canadian_number: canadianNumber,
      receptionists: await receptionistsForApi(tx, businessId),
      kept_with_team: keptWithTeam,
    };
  });
}
