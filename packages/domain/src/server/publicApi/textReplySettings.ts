import type { ApiTextReplySettings, ApiTextReplySettingsUpdate, ApiTextReplySettingsUpdated } from "@lobbystack/shared";

import type { DomainContext } from "../context";
import { loadTextReplyModeInTransaction, saveTextReplyModeInTransaction, textsFromCanadianNumberInTransaction } from "../textReplies/settings";
import { conflict } from "./errors";
import { callerAudit, inBusiness, type ApiCaller } from "./operations";

// Answer texts in the v1 API (docs/roadmap/sms-ai-replies.md): GET and PATCH
// /text-reply-settings, and MCP's get_ and update_text_reply_settings. The
// admin answers 404 before these run while AI_TEXT_REPLIES_ENABLED is off.
// A change goes through the dashboard's own function, which records who made
// it and leaves with the team the conversations it was answering; and, as
// AI settings won't, turning it on is refused until the business texts from
// a Canadian local number, the only kind replies go out from.

/** The business's Answer texts setting, and whether it texts from a Canadian local number of its own. */
export async function getTextReplySettingsForApi(context: DomainContext, caller: ApiCaller): Promise<ApiTextReplySettings> {
  return await inBusiness(context, caller, async (tx) => ({
    mode: await loadTextReplyModeInTransaction(tx, { businessId: caller.businessId }),
    canadian_number: await textsFromCanadianNumberInTransaction(tx, { businessId: caller.businessId }),
  }));
}

/** Turns Answer texts on or off. The mode it already has changes nothing; turning it on without a Canadian local number is a 409. */
export async function updateTextReplySettingsForApi(context: DomainContext, caller: ApiCaller, input: ApiTextReplySettingsUpdate): Promise<ApiTextReplySettingsUpdated> {
  return await inBusiness(context, caller, async (tx) => {
    const businessId = caller.businessId;
    const canadianNumber = await textsFromCanadianNumberInTransaction(tx, { businessId });
    const before = await loadTextReplyModeInTransaction(tx, { businessId });
    if (before === "off" && input.mode !== "off" && !canadianNumber) {
      throw conflict("Answer texts needs a Canadian local number of the business's own, since replies go out only from one. Find one with POST /phone-numbers/search.");
    }
    const saved = await saveTextReplyModeInTransaction(tx, { businessId, mode: input.mode, audit: callerAudit(caller) });
    return { mode: saved.mode, canadian_number: canadianNumber, kept_with_team: saved.keptWithTeam };
  });
}
