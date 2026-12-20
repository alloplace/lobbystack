import { z } from "zod";

import { textReplyModes } from "../textReplies";

// Whether the receptionist answers the texts people send the business's
// number, in the v1 API (docs/roadmap/sms-ai-replies.md): GET and PATCH
// /text-reply-settings, the dashboard's Answer texts on AI settings. Both
// answer 404 while the deployment's AI_TEXT_REPLIES_ENABLED is off, as if
// they weren't there, as the dashboard shows nothing of it then.

const mode = z.enum(textReplyModes).describe("off: the team answers every text, as before this setting. always: the receptionist answers texts from Canadian phones, at any hour, unless the team is in the conversation, the texter opted out, a cap is reached or the business's AI replies are used up. Then the team gets its usual alert instead.");

export const apiTextReplySettingsSchema = z.object({
  mode,
  canadian_number: z.boolean().describe("Whether the business texts from a Canadian local number of its own, the only kind replies go out from. Without one the receptionist stays quiet whatever mode says, and turning the setting on is a 409."),
}).describe("Whether the receptionist answers the texts people send the business's number: Answer texts on the dashboard's AI settings.");

export const apiTextReplySettingsUpdateSchema = z.strictObject({ mode }).describe("Turns Answer texts on or off for every receptionist of the business.");

export const apiTextReplySettingsUpdatedSchema = apiTextReplySettingsSchema.extend({
  kept_with_team: z.number().int().min(0).describe("How many open text conversations stayed with the team when this turned the setting on: those a team member wrote in during the last 12 hours, as if they took them over then. The receptionist answers them again after Resume AI in Messages, or a text after 12 hours with no message from the team. 0 for any other change."),
}).describe("Answer texts after the change.");

export type ApiTextReplySettings = z.infer<typeof apiTextReplySettingsSchema>;
export type ApiTextReplySettingsUpdate = z.infer<typeof apiTextReplySettingsUpdateSchema>;
export type ApiTextReplySettingsUpdated = z.infer<typeof apiTextReplySettingsUpdatedSchema>;
