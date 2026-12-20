import type { SmsConsentOnFile, TextCode } from "@lobbystack/domain";
import { isBusinessOpen } from "@lobbystack/shared";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import { textConsentFor } from "./textReplies";
import type { AgentToolContext } from "./tools";

// The tools only a text conversation has (docs/roadmap/sms-ai-replies.md).
// None changes anything while the model runs: each tells the reply job what
// the customer asked for, and the job acts on it once the model is done. It
// opts the number out and sends the one confirmation in place of a reply,
// hands the conversation to the team, saves the reply and alerts them, or
// saves the customer's answer about texts about their appointments with the
// reply that confirms it.

/** A text conversation's reply: whether it is the first, and where its tools tell the reply job what the customer asked for. */
export type TextReplyHooks = {
  /** No reply from the receptionist in the past day, or a team message since its last one: the reply says it's the business's AI assistant. */
  firstReply: boolean;
  /** The customer asked not to get texts from the business any more; the confirmation goes out in French when they wrote in French. */
  optOut: (language: "en" | "fr") => void;
  /** The customer asked for someone from the team, with what they need in a few words for the team's alert. */
  passToTeam: (reason: string | undefined) => void;
  /** The customer's answer on file about texts about their appointments, which the reply job read. Left out, nothing is asked. */
  textConsent?: SmsConsentOnFile | undefined;
  /** The customer said whether they want texts about their appointments: the reply job saves it with the reply that confirms it. */
  textPreference?: ((answer: "agreed" | "declined") => void) | undefined;
  /** The code that names who the texts the reply answers are about, which the reply job read: a sign's or an MLS® number. */
  textCode?: TextCode | undefined;
};

/**
 * optOutOfTexts and passToTeam, on a text conversation the reply job runs, and
 * recordTextPreference where it asks about texts about appointments; no tools
 * anywhere else.
 */
export function createTextTools(context: Pick<AgentToolContext, "snapshot" | "channel" | "textReply" | "callerPhone" | "intakeOnly">): ToolSet {
  const hooks = context.textReply;
  if (context.channel !== "sms" || !hooks) return {};
  const { snapshot } = context;
  // Only START undoes an opt-out, so the tool isn't offered after one.
  const consent = textConsentFor(snapshot, { callerPhone: context.callerPhone, intakeOnly: context.intakeOnly, textConsent: hooks.textConsent });
  const textPreference = consent && consent !== "opted_out" ? hooks.textPreference : undefined;
  return {
    ...(textPreference ? {
      recordTextPreference: tool({
        description: "Save the customer's answer as soon as they say whether they want texts about their appointments, such as reminders, even several texts after you asked. A yes to a time or to booking isn't a yes to texts.",
        inputSchema: z.object({ answer: z.enum(["agreed", "declined"]) }),
        execute: async ({ answer }) => {
          textPreference(answer);
          return {
            ok: true,
            status: answer === "agreed"
              ? "Saved with your reply: this number will get texts about its appointments, such as a reminder the day before. Tell the customer, and that they can reply STOP at any time to stop them."
              : "Saved with your reply: this number won't get texts about its appointments. Tell the customer briefly.",
          };
        },
      }),
    } : {}),
    optOutOfTexts: tool({
      description: "Stop every text from the business to this customer, when they ask for that in any words or language, such as \"please stop texting me\". A confirmation goes out by itself, so don't write a reply after it.",
      inputSchema: z.object({ language: z.enum(["en", "fr"]).optional().describe("fr when the customer writes in French, so the confirmation is in French; en otherwise.") }),
      execute: async ({ language }) => {
        hooks.optOut(language ?? "en");
        return { ok: true, status: "The customer won't get texts from the business any more. A confirmation goes out by itself, so don't write a reply." };
      },
    }),
    passToTeam: tool({
      description: "Ask someone from the team to answer this conversation, when the customer asks for a person or a rule says to transfer them. The team gets an alert and answers here by text.",
      inputSchema: z.object({ reason: z.string().max(200).optional().describe("What the customer needs, in a few words, for the team's alert.") }),
      execute: async ({ reason }) => {
        hooks.passToTeam(reason?.trim() || undefined);
        // Outside the business's opening hours the team answers once it's open.
        const closed = snapshot.hours.length > 0 && !isBusinessOpen(snapshot);
        return {
          ok: true,
          status: closed
            ? "The team was told. It's outside opening hours, so tell the customer someone from the team will text them back here once the business is open."
            : "The team was told. Tell the customer someone from the team will text them back here soon.",
        };
      },
    }),
  };
}
